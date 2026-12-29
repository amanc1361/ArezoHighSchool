package academy

import (
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"os"
	"testing"
	"time"

	_ "github.com/lib/pq"
)

// Proposal example: group course, 12 sessions, 4 already held when the
// trainee joins, 400,000 toman (4,000,000 rials) per session, 10% discount
// => 8 x 400,000 = 3,200,000 minus 10% = 2,880,000 toman payable.
func TestCalculateTuitionRemainingSessionsPercentDiscount(t *testing.T) {
	q, err := CalculateTuition("group", 12, 4, 4000000, TuitionTerms{
		EnrolledOn: "2026-12-29", DiscountKind: "percent", DiscountValue: 1000,
		PaymentKind: "installments", InstallmentCount: 2,
		DueDates: []string{"2026-12-29", "2027-01-29"}})
	if err != nil {
		t.Fatal(err)
	}
	if q.RemainingSessions != 8 || q.Gross != 32000000 || q.DiscountAmount != 3200000 || q.Net != 28800000 {
		t.Fatalf("quote = %+v", q)
	}
	if len(q.Installments) != 2 || q.Installments[0].Amount != 14400000 || q.Installments[1].Amount != 14400000 {
		t.Fatalf("installments = %+v", q.Installments)
	}
}

func TestCalculateTuitionAmountDiscountCash(t *testing.T) {
	q, err := CalculateTuition("private", 10, 0, 8000000, TuitionTerms{
		EnrolledOn: "2026-12-29", DiscountKind: "amount", DiscountValue: 5000000, PaymentKind: "cash"})
	if err != nil {
		t.Fatal(err)
	}
	if q.Gross != 80000000 || q.Net != 75000000 || len(q.Installments) != 1 || q.Installments[0].Due != "2026-12-29" {
		t.Fatalf("quote = %+v", q)
	}
}

func TestCalculateTuitionInstallmentRemainderAndDefaultDues(t *testing.T) {
	q, err := CalculateTuition("semi_private", 3, 0, 1000000, TuitionTerms{
		EnrolledOn: "2026-12-29", PaymentKind: "installments", InstallmentCount: 3})
	if err != nil {
		t.Fatal(err)
	}
	sum := int64(0)
	for _, plan := range q.Installments {
		sum += plan.Amount
	}
	if sum != q.Net || q.Installments[2].Amount != 1000000 || q.Installments[1].Due != "2027-01-29" {
		t.Fatalf("quote = %+v", q)
	}
}

func TestCalculateTuitionRejects(t *testing.T) {
	cases := []TuitionTerms{
		{EnrolledOn: "2026-12-29", DiscountKind: "percent", DiscountValue: 10000},                                                    // 100%
		{EnrolledOn: "2026-12-29", DiscountKind: "amount", DiscountValue: 999999999},                                                 // over gross
		{EnrolledOn: "2026-12-29", PaymentKind: "installments", InstallmentCount: 1},                                                 // too few
		{EnrolledOn: "2026-12-29", PaymentKind: "installments", InstallmentCount: 2, DueDates: []string{"2027-02-01", "2027-01-01"}}, // unordered dues
		{EnrolledOn: "bad-date"},
	}
	for i, terms := range cases {
		if _, err := CalculateTuition("group", 12, 0, 4000000, terms); err == nil {
			t.Fatalf("case %d accepted: %+v", i, terms)
		}
	}
	// All sessions already held: nothing left to sell.
	if _, err := CalculateTuition("group", 12, 12, 4000000, TuitionTerms{EnrolledOn: "2026-12-29"}); err == nil {
		t.Fatal("finished course accepted")
	}
	// Manual remaining override (sessions not generated yet).
	q, err := CalculateTuition("group", 12, 0, 4000000, TuitionTerms{EnrolledOn: "2026-12-29", RemainingSessions: 5})
	if err != nil || q.Gross != 20000000 {
		t.Fatalf("override = %+v %v", q, err)
	}
}

func TestPerSessionCreditAndCourseTypes(t *testing.T) {
	if got := PerSessionCredit(28800000, 8, 4000000); got != 3600000 {
		t.Fatalf("credit = %d", got)
	}
	if got := PerSessionCredit(0, 0, 4000000); got != 4000000 {
		t.Fatalf("legacy credit = %d", got)
	}
	if !courseTypeCapacityOK("private", 1) || courseTypeCapacityOK("private", 2) ||
		!courseTypeCapacityOK("semi_private", 5) || courseTypeCapacityOK("semi_private", 6) ||
		!courseTypeCapacityOK("group", 20) || courseTypeCapacityOK("group", 1) {
		t.Fatal("capacity rules wrong")
	}
}

func TestRecurringDates(t *testing.T) {
	// 2026-12-26 is a Saturday; Sat(6)+Mon(1) over two weeks.
	dates := RecurringDates([]int{6, 1}, "2026-12-26", "2027-01-08", 200)
	want := []string{"2026-12-26", "2026-12-28", "2027-01-02", "2027-01-04"}
	if len(dates) != len(want) {
		t.Fatalf("dates = %v", dates)
	}
	for i := range want {
		if dates[i] != want[i] {
			t.Fatalf("dates = %v", dates)
		}
	}
	if RecurringDates([]int{9}, "2026-12-26", "2027-01-08", 10) != nil {
		t.Fatal("invalid weekday accepted")
	}
}

// Full flow on a real database: mid-course enrollment tuition, installments,
// recurring generation, academy cancel with credit and with makeup, edit/archive.
func TestMahoorTuitionFlow(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires an isolated PostgreSQL database")
	}
	ctx := context.Background()
	db, err := sql.Open("postgres", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = migrations.Apply(ctx, db, false); err != nil {
		t.Fatal(err)
	}
	uid := func() string {
		var id string
		if err := db.QueryRow(`SELECT gen_random_uuid()::text`).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	actor := func(role string) (string, []byte) {
		name := "academy-tuition-" + uid()
		var id int64
		if err := db.QueryRow(`INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused') RETURNING id`, name).Scan(&id); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO memberships(account_id,center,role) VALUES($1,'academy',$2)`, id, role); err != nil {
			t.Fatal(err)
		}
		h := sha256.Sum256([]byte(uid()))
		if _, err := db.Exec(`INSERT INTO sessions(token_hash,account_id,center,expires_at) VALUES($1,$2,'academy',now()+interval '1 hour')`, h[:], id); err != nil {
			t.Fatal(err)
		}
		return name, h[:]
	}
	_, admin := actor("admin")
	teacherName, _ := actor("teacher")
	studentName, _ := actor("student")
	lateName, _ := actor("student")
	zone, _ := time.LoadLocation("Asia/Tehran")
	now := time.Now().In(zone)
	start := now.Format(time.DateOnly)
	end := now.AddDate(0, 3, 0).Format(time.DateOnly)
	s := Store{DB: db}
	course, err := s.Create(ctx, admin, "academy", CourseInput{
		RequestID: uid(), Code: "T-" + uid(), Title: "کنکور هنر", Teacher: teacherName,
		StartsOn: start, EndsOn: end, Capacity: 20, SessionMinutes: 90, TotalMinutes: 1080,
		Fee: 48000000, SessionCount: 12, SessionFee: 4000000, CourseType: "group",
		ScheduleWeekdays: []int{6, 1}, ScheduleStartMinute: 540, ScheduleEndMinute: 630})
	if err != nil {
		t.Fatal("create", err)
	}
	if course.CourseType != "group" || len(course.ScheduleWeekdays) != 2 {
		t.Fatalf("course = %+v", course)
	}
	// First trainee joins at the start, cash.
	first, err := s.Enroll(ctx, admin, "academy", course.ID, EnrollmentInput{
		RequestID: uid(), Student: studentName,
		TuitionTerms: TuitionTerms{EnrolledOn: start, PaymentKind: "cash"}})
	if err != nil {
		t.Fatal("enroll first", err)
	}
	if first.Net != 48000000 || first.RemainingSessions != 12 {
		t.Fatalf("first = %+v", first)
	}
	// Generate 4 sessions, then a late joiner pays only the remaining 8
	// minus 10%, in 2 installments (the proposal example).
	dates := []string{}
	for i := 1; len(dates) < 4; i++ {
		dates = append(dates, now.AddDate(0, 0, i).Format(time.DateOnly))
	}
	var sessionIDs []string
	for _, date := range dates {
		session, err := s.CreateSession(ctx, admin, "academy", course.ID,
			SessionInput{RequestID: uid(), Date: date, StartMinute: 540, EndMinute: 630})
		if err != nil {
			t.Fatal("session", date, err)
		}
		sessionIDs = append(sessionIDs, session.ID)
	}
	enrolledOn := now.AddDate(0, 0, 10).Format(time.DateOnly)
	quote, err := s.Quote(ctx, admin, "academy", course.ID, TuitionTerms{
		EnrolledOn: enrolledOn, DiscountKind: "percent", DiscountValue: 1000,
		PaymentKind: "installments", InstallmentCount: 2})
	if err != nil {
		t.Fatal("quote", err)
	}
	if quote.HeldSessions != 4 || quote.RemainingSessions != 8 || quote.Net != 28800000 {
		t.Fatalf("quote = %+v", quote)
	}
	late, err := s.Enroll(ctx, admin, "academy", course.ID, EnrollmentInput{
		RequestID: uid(), Student: lateName,
		TuitionTerms: TuitionTerms{EnrolledOn: enrolledOn, DiscountKind: "percent", DiscountValue: 1000,
			PaymentKind: "installments", InstallmentCount: 2,
			DueDates: []string{enrolledOn, now.AddDate(0, 1, 10).Format(time.DateOnly)}}})
	if err != nil {
		t.Fatal("enroll late", err)
	}
	if late.Fee != 32000000 || late.Discount != 3200000 || len(late.Installments) != 2 {
		t.Fatalf("late = %+v", late)
	}
	var installmentSum int64
	if err = db.QueryRow(`SELECT coalesce(sum(amount),0) FROM tuition_installments WHERE center='academy' AND enrollment_id=$1`, late.ID).Scan(&installmentSum); err != nil || installmentSum != 28800000 {
		t.Fatal("installment sum", installmentSum, err)
	}
	// Recurring generation on Sat+Mon fills more sessions without duplicates.
	recurring, err := s.CreateRecurringSessions(ctx, admin, "academy", course.ID, RecurringInput{
		RequestID: uid(), Weekdays: []int{6, 1},
		FromDate: now.AddDate(0, 0, 14).Format(time.DateOnly), ToDate: now.AddDate(0, 1, 14).Format(time.DateOnly),
		StartMinute: 540, EndMinute: 630})
	if err != nil {
		t.Fatal("recurring", err)
	}
	if len(recurring.Created) == 0 {
		t.Fatalf("recurring created none: %+v", recurring)
	}
	// Academy cancels a session -> credit for the enrolled trainee.
	cancelled, err := s.CancelSession(ctx, admin, "academy", course.ID, sessionIDs[0], CancelInput{
		RequestID: uid(), Reason: "تعطیلی آموزشگاه", Remedy: "credit"})
	if err != nil {
		t.Fatal("cancel credit", err)
	}
	if cancelled.Trainees != 1 || cancelled.CreditTotal != 4000000 {
		t.Fatalf("cancelled = %+v", cancelled)
	}
	// Academy cancels another -> makeup session replaces it.
	makeupDate := now.AddDate(0, 2, 0).Format(time.DateOnly)
	made, err := s.CancelSession(ctx, admin, "academy", course.ID, sessionIDs[1], CancelInput{
		RequestID: uid(), Reason: "بیماری مربی", Remedy: "makeup",
		MakeupDate: makeupDate, MakeupStartMinute: 540, MakeupEndMinute: 630})
	if err != nil {
		t.Fatal("cancel makeup", err)
	}
	if made.MakeupSessionID == "" {
		t.Fatalf("made = %+v", made)
	}
	// Edit + archive.
	edited, err := s.UpdateCourse(ctx, admin, "academy", course.ID, CourseEdit{
		Title: "کنکور هنر پیشرفته", StartsOn: start, EndsOn: end, Capacity: 24,
		CourseType: "group", SessionCount: 12, SessionFee: 4500000,
		ScheduleWeekdays: []int{6, 1}, ScheduleStartMinute: 540, ScheduleEndMinute: 630})
	if err != nil {
		t.Fatal("edit", err)
	}
	if edited.SessionFee != 4500000 || edited.Fee != 54000000 {
		t.Fatalf("edited = %+v", edited)
	}
	archived, err := s.ArchiveCourse(ctx, admin, "academy", course.ID, true)
	if err != nil || !archived.Archived {
		t.Fatal("archive", archived, err)
	}
	listed, err := s.Courses(ctx, admin, "academy")
	if err != nil || len(listed) == 0 {
		t.Fatal("list courses", len(listed), err)
	}
	if _, err = s.Trainees(ctx, admin, "academy"); err != nil {
		t.Fatal("trainees", err)
	}
	if _, err = s.AllSessions(ctx, admin, "academy"); err != nil {
		t.Fatal("all sessions", err)
	}
	overview, err := s.Overview(ctx, admin, "academy")
	if err != nil {
		t.Fatal("overview", err)
	}
	if overview.Credits < 4000000 {
		t.Fatalf("overview = %+v", overview)
	}
}

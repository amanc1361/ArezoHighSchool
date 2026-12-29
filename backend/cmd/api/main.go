package main

import (
	"arezo/internal/academy"
	"arezo/internal/attempts"
	"arezo/internal/attendance"
	"arezo/internal/backup"
	"arezo/internal/calendar"
	"arezo/internal/classroom"
	"arezo/internal/deletion"
	"arezo/internal/education"
	"arezo/internal/enrollment"
	"arezo/internal/exams"
	"arezo/internal/examschedule"
	"arezo/internal/guardians"
	"arezo/internal/httpapi"
	"arezo/internal/identity"
	"arezo/internal/marking"
	"arezo/internal/mobile"
	"arezo/internal/notifications"
	"arezo/internal/onlineclass"
	"arezo/internal/postgres"
	"arezo/internal/questions"
	"arezo/internal/questionword"
	"arezo/internal/reports"
	"arezo/internal/sessions"
	"arezo/internal/sharedfiles"
	"arezo/internal/sitecontent"
	"arezo/internal/tasks"
	"arezo/internal/timetable"
	"arezo/internal/tuition"
	"arezo/internal/weekly"
	"context"
	"database/sql"
	_ "github.com/lib/pq"
	"log"
	"net/http"
	"os"
	"time"
)

func main() {
	db, err := sql.Open("postgres", os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(16)
	db.SetMaxIdleConns(8)
	db.SetConnMaxIdleTime(5 * time.Minute)
	ttl, err := time.ParseDuration(os.Getenv("SESSION_TTL"))
	if err != nil || ttl <= 0 {
		log.Fatal("set a positive SESSION_TTL")
	}
	sms, err := mobile.New(db, os.Getenv("SMS_MASTER_KEY"), os.Getenv("SMS_ADMIN_USERNAME"), os.Getenv("SMS_LOCAL") == "true")
	if err != nil {
		log.Fatal(err)
	}
	push, err := notifications.PushFromEnv()
	if err != nil {
		log.Fatal(err)
	}
	content := sitecontent.Service{DB: db}
	if err = content.Initialize(context.Background()); err != nil {
		log.Fatal(err)
	}
	questionStore := questions.Postgres{DB: db}
	var handler http.Handler = httpapi.New(identity.New(postgres.Identity{DB: db}, ttl), os.Getenv("COOKIE_SECURE") != "false")
	handler = httpapi.MobileRoutes(handler, sms)
	handler = httpapi.TuitionRoutes(handler, tuition.Store{DB: db})
	handler = httpapi.AcademyRoutes(handler, academy.Store{DB: db})
	handler = httpapi.TaskRoutes(handler, tasks.Store{DB: db})
	handler = httpapi.ExamScheduleRoutes(handler, examschedule.Store{DB: db})
	handler = httpapi.SharedFileRoutes(handler, sharedfiles.Store{DB: db})
	handler = httpapi.BackupRoutes(handler, db, backup.FromEnv(db))
	handler = httpapi.OnlineClassRoutes(handler, onlineclass.Store{DB: db})
	handler = httpapi.NotificationRoutes(handler, notifications.Store{DB: db, Sender: sms, Push: push})
	handler = httpapi.SiteRoutes(handler, content)
	handler = httpapi.QuestionRoutes(handler, questions.Service{Repository: questionStore}, questionStore)
	wordStore := questionword.Store{DB: db}
	if endpoint := os.Getenv("WORD_CONVERTER_URL"); endpoint != "" {
		wordStore.Converter = questionword.HTTPConverter{URL: endpoint}
	}
	handler = httpapi.WordRoutes(handler, wordStore)
	handler = httpapi.MarkingRoutes(handler, marking.Store{DB: db})
	handler = httpapi.AttemptRoutes(handler, attempts.Store{DB: db})
	handler = httpapi.ExamRoutes(handler, exams.Service{Repository: exams.Postgres{DB: db}, Images: questionStore})
	handler = httpapi.EducationRoutes(handler, education.Service{Repository: education.Postgres{DB: db}}, education.InstructorService{Repository: education.Postgres{DB: db}}, education.PlanningService{Repository: education.Postgres{DB: db}})
	handler = httpapi.EnrollmentRoutes(handler, enrollment.Service{Repository: enrollment.Postgres{DB: db}})
	handler = httpapi.GuardianRoutes(handler, guardians.Service{Repository: guardians.Postgres{DB: db}})
	handler = httpapi.CalendarRoutes(handler, calendar.Service{Repository: calendar.Postgres{DB: db}})
	handler = httpapi.ReportRoutes(handler, reports.Service{Repository: reports.Postgres{DB: db}})
	handler = httpapi.ClassroomRoutes(handler, classroom.Service{Repository: classroom.Postgres{DB: db}})
	handler = httpapi.AttendanceRoutes(handler, attendance.Service{Repository: attendance.Postgres{DB: db}})
	handler = httpapi.ChangeRoutes(handler, weekly.ChangeService{Repository: weekly.Postgres{DB: db}})
	handler = httpapi.PublicationRoutes(handler, weekly.PublicationService{Repository: weekly.Postgres{DB: db}})
	handler = httpapi.WeeklyRoutes(handler, weekly.Service{Repository: weekly.Postgres{DB: db}})
	handler = httpapi.BellRoutes(handler, timetable.Service{Repository: timetable.Postgres{DB: db}})
	handler = httpapi.SessionRoutes(handler, sessions.Service{Repository: sessions.Postgres{DB: db}})
	handler = httpapi.DeletionRoutes(handler, deletion.Service{DB: db})
	srv := http.Server{Addr: os.Getenv("LISTEN_ADDR"), Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(srv.ListenAndServe())
}

import fs from "node:fs";
import { randomUUID } from "node:crypto";
const out = process.argv[2] || "/tmp/arezo-demo-scenario.sql";
const today = process.argv[3] || "2026-12-07";
const uid = () => randomUUID(),
  q = (v) =>
    v === null
      ? "NULL"
      : typeof v === "number"
        ? String(v)
        : typeof v === "boolean"
          ? v
            ? "true"
            : "false"
          : "'" + String(v).replaceAll("'", "''") + "'",
  json = (v) => q(JSON.stringify(v)) + "::jsonb";
const sql = [];
const emit = (s) => sql.push(s + ";");
const add = (d, n) => {
  const a = new Date(d + "T12:00:00Z");
  a.setUTCDate(a.getUTCDate() + n);
  return a.toISOString().slice(0, 10);
};
const ts = (d, minute) =>
  `${d}T${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}:00+03:30`;
const year = "51db4b73-6670-4a31-9c35-ba8eaa9da2db",
  track = "8bd25d75-c1de-48c2-8caa-eeb4cb503c4a",
  grade = "6738266d-d490-4f4d-b2b7-969b004b10a9",
  period = "a20fe41c-4ab6-48e8-a7ec-a6dd87869154";
const start = "2026-09-23",
  end = "2027-09-22";
const classId =
  "(SELECT id FROM education_classes WHERE center='school' AND code='۱۱۰۱' AND year_id=" +
  q(year) +
  ")";
const user = (u) => `(SELECT id FROM accounts WHERE username=${q(u)})`;
const teachers = [
  ["roya", "رؤیا احمدی"],
  ["demo.teacher02", "مریم رضایی"],
  ["demo.teacher03", "زهرا محمدی"],
  ["demo.teacher04", "نیلوفر کریمی"],
  ["demo.teacher05", "الهام حسینی"],
];
const students = [
  ["sara", "سارا امینی"],
  ["demo.student02", "نازنین احمدی"],
  ["demo.student03", "هستی رضایی"],
  ["demo.student04", "فاطمه محمدی"],
  ["demo.student05", "آوا کریمی"],
  ["demo.student06", "یلدا حسینی"],
  ["demo.student07", "ستایش موسوی"],
  ["demo.student08", "نیایش مرادی"],
  ["demo.student09", "رها جعفری"],
  ["demo.student10", "باران شریفی"],
];
const courses = [
  {
    id: "c84b9c2e-91b2-472a-852a-c696da574d5e",
    title: "برنامه نویسی وب",
    modules: ["پودمان ۱", "پودمان ۲", "پودمان ۳", "پودمان ۴", "پودمان ۵"],
  },
  {
    id: uid(),
    title: "نصب و راه‌اندازی سیستم‌های رایانه‌ای",
    modules: [
      "آماده‌سازی رایانه",
      "نصب سیستم‌عامل",
      "راه‌اندازی شبکه محلی",
      "نگهداری و عیب‌یابی",
      "ارائهٔ پروژهٔ عملی",
    ],
  },
  { id: uid(), title: "ریاضی ۱", modules: [] },
  { id: uid(), title: "زبان انگلیسی ۱", modules: [] },
  { id: uid(), title: "دانش فنی پایه", modules: [] },
].map((c, i) => ({
  ...c,
  teacher: teachers[i],
  instructor: uid(),
  offering: uid(),
}));
const kind = uid(),
  computer = uid(),
  projector = uid(),
  space = uid(),
  patternId = uid(),
  shiftId = uid(),
  planId = uid(),
  publicationId = uid();
const saturday = add(
  today,
  -((new Date(today + "T12:00:00Z").getUTCDay() + 1) % 7),
);
const rangeStart = add(saturday, -14),
  rangeEnd = add(saturday, 13);
const schedule = [
  [0, 1],
  [2, 3],
  [4, 0],
  [1, 2],
  [3, 4],
];
const slots = [],
  entries = [];
for (let day = 0; day < 5; day++)
  for (let bell = 0; bell < 2; bell++) {
    const id = uid(),
      course = courses[schedule[day][bell]],
      startMinute = bell ? 580 : 480,
      endMinute = startMinute + 80;
    slots.push({
      id,
      shiftId,
      weekday: (day + 6) % 7,
      title: bell ? "زنگ دوم" : "زنگ اول",
      kind: "teaching",
      startMinute,
      endMinute,
    });
    entries.push({
      id: uid(),
      classId: null,
      offeringId: course.offering,
      slotIds: [id],
      spaceId: space,
      instructorIds: [course.instructor],
      lessonKind: course.modules.length ? "practical" : "theory",
      note: "برنامهٔ نمایشی کلاس دهم شبکه",
      day,
      bell,
      course,
    });
  }
for (let day = 0; day < 5; day++)
  slots.push({
    id: uid(),
    shiftId,
    weekday: (day + 6) % 7,
    title: "استراحت",
    kind: "break",
    startMinute: 560,
    endMinute: 580,
  });
sql.push("\\set ON_ERROR_STOP on", "BEGIN;");
emit("SELECT pg_advisory_xact_lock(hashtext('arezo.coherent-demo'))");
emit(
  "CREATE TABLE IF NOT EXISTS demo_scenarios(name text PRIMARY KEY,manifest jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now())",
);
emit(
  "DO $$ BEGIN IF EXISTS(SELECT FROM demo_scenarios WHERE name='coherent-school-v1') THEN RAISE EXCEPTION 'scenario already exists; use its manifest instead of duplicating';END IF;IF (SELECT max(version) FROM schema_versions)<29 THEN RAISE EXCEPTION 'migration 029 required';END IF;END $$",
);
for (const [username, name] of [
  ...teachers.slice(1),
  ...students.slice(1),
  ["demo.parent01", "نرگس امینی"],
])
  emit(
    `INSERT INTO accounts(username,display_name,password_hash) VALUES(${q(username)},${q(name)},crypt('Arezo-demo-1405',gen_salt('bf',10)))`,
  );
for (const [username] of teachers.slice(1))
  emit(
    `INSERT INTO memberships(account_id,center,role) VALUES(${user(username)},'school','teacher')`,
  );
for (const [username] of students.slice(1))
  emit(
    `INSERT INTO memberships(account_id,center,role) VALUES(${user(username)},'school','student')`,
  );
emit(
  `INSERT INTO memberships(account_id,center,role) VALUES(${user("demo.parent01")},'school','guardian')`,
);
emit(
  `INSERT INTO education_resource_definitions(center,id,kind,code,title) VALUES('school',${q(kind)},'space-type','DEMO-COMPUTER-LAB','کارگاه رایانه'),('school',${q(computer)},'equipment','DEMO-COMPUTER','رایانه'),('school',${q(projector)},'equipment','DEMO-PROJECTOR','ویدئوپروژکتور')`,
);
emit(
  `INSERT INTO education_spaces(center,id,kind_id,code,title,capacity,location) VALUES('school',${q(space)},${q(kind)},'DEMO-LAB-01','کارگاه رایانه ۱',12,'ساختمان اصلی، طبقهٔ اول')`,
);
emit(
  `INSERT INTO education_space_equipment(center,space_id,equipment_id,quantity) VALUES('school',${q(space)},${q(computer)},10),('school',${q(space)},${q(projector)},1)`,
);
for (const [i, c] of courses.entries()) {
  if (i > 0)
    emit(
      `INSERT INTO education_catalog(center,id,kind,code,title,branch,course_type,track_id,modules) VALUES('school',${q(c.id)},'course',${q("DEMO-COURSE-" + i)},${q(c.title)},${q("technical")},${q(c.modules.length ? "modular" : "annual")},${q(track)},${json(c.modules)})`,
    );
  emit(
    `INSERT INTO education_instructors(center,id,year_id,account_id,daily_minutes,weekly_minutes,availability) VALUES('school',${q(c.instructor)},${q(year)},${user(c.teacher[0])},240,720,${json(Array.from({ length: 5 }, (_, day) => ({ day, start: 480, end: 720 })))})`,
  );
  emit(
    `INSERT INTO education_instructor_courses(center,instructor_id,course_id) VALUES('school',${q(c.instructor)},${q(c.id)})`,
  );
  emit(
    `INSERT INTO education_offerings(center,id,year_id,period_id,class_id,course_id,title,capacity,theory_minutes,practical_minutes,session_minutes,space_kind_id,preferred_space_id) VALUES('school',${q(c.offering)},${q(year)},${q(period)},${classId},${q(c.id)},${q(c.title)},10,${c.modules.length ? 0 : 3200},${c.modules.length ? 3200 : 0},ARRAY[80],${q(kind)},${q(space)})`,
  );
  emit(
    `INSERT INTO education_offering_instructors(center,offering_id,year_id,instructor_id) VALUES('school',${q(c.offering)},${q(year)},${q(c.instructor)})`,
  );
}
for (const [username] of students) {
  const existing = username === "sara",
    enrollment = existing ? "30e1db9f-3083-458f-958e-6122d8a87671" : uid(),
    membership = uid();
  if (!existing) {
    emit(
      `INSERT INTO student_enrollments(center,id,year_id,account_id,track_id,grade_id,starts_on,ends_on,note) VALUES('school',${q(enrollment)},${q(year)},${user(username)},${q(track)},${q(grade)},${q(start)},${q(end)},'سناریوی نمایشی منسجم؛ دادهٔ واقعی هنرجو نیست')`,
    );
    emit(
      `INSERT INTO student_class_memberships(center,id,year_id,enrollment_id,class_id,starts_on,ends_on) VALUES('school',${q(membership)},${q(year)},${q(enrollment)},${classId},${q(start)},${q(end)})`,
    );
  }
  const membershipSQL = existing
    ? `(SELECT id FROM student_class_memberships WHERE center='school' AND enrollment_id=${q(enrollment)} AND deleted_at IS NULL)`
    : q(membership);
  for (const c of courses)
    emit(
      `INSERT INTO student_unit_selections(center,year_id,enrollment_id,membership_id,offering_id,starts_on,ends_on) VALUES('school',${q(year)},${q(enrollment)},${membershipSQL},${q(c.offering)},${q(start)},${q(end)})`,
    );
}
emit(
  `INSERT INTO guardian_links(center,guardian_id,student_id,kind,starts_on,ends_on,view_enrollment,view_classes,view_units,view_attendance,view_learning) VALUES('school',${user("demo.parent01")},${user("sara")},'mother',${q(start)},${q(end)},true,true,true,true,true)`,
);
const pattern = {
  id: patternId,
  yearId: year,
  periodId: period,
  title: "شیفت صبح دهم شبکه",
  startsOn: start,
  endsOn: end,
  active: true,
  revision: 1,
  periodTitle: "دوره متوسطه اول",
  shifts: [{ id: shiftId, title: "صبح" }],
  slots,
};
emit(
  `INSERT INTO calendar_bell_patterns(center,id,year_id,period_id,title,starts_on,ends_on,shifts,slots) VALUES('school',${q(patternId)},${q(year)},${q(period)},${q(pattern.title)},${q(start)},${q(end)},${json(pattern.shifts)},${json(slots)})`,
);
emit(
  `INSERT INTO calendar_weekly_plans(center,id,year_id,pattern_id,period_id,title,pattern_snapshot) VALUES('school',${q(planId)},${q(year)},${q(patternId)},${q(period)},'برنامهٔ هفتگی دهم شبکه',${json(pattern)})`,
);
emit(
  `INSERT INTO calendar_weekly_classes(center,plan_id,year_id,class_id) VALUES('school',${q(planId)},${q(year)},${classId})`,
);
for (const e of entries) {
  emit(
    `INSERT INTO calendar_weekly_entries(center,id,plan_id,year_id,class_id,offering_id,space_id,slot_ids,lesson_kind,note) VALUES('school',${q(e.id)},${q(planId)},${q(year)},${classId},${q(e.course.offering)},${q(space)},ARRAY[${e.slotIds.map(q).join(",")}]::uuid[],${q(e.lessonKind)},${q(e.note)})`,
  );
  emit(
    `INSERT INTO calendar_weekly_instructors(center,plan_id,entry_id,year_id,instructor_id) VALUES('school',${q(planId)},${q(e.id)},${q(year)},${q(e.course.instructor)})`,
  );
}
for (const c of courses)
  emit(
    `INSERT INTO calendar_weekly_goals(center,plan_id,year_id,offering_id,minutes) VALUES('school',${q(planId)},${q(year)},${q(c.offering)},160)`,
  );
const publicPlan = {
  yearId: year,
  patternId,
  title: "برنامهٔ هفتگی دهم شبکه",
  classIds: [],
  entries: entries.map(({ day, bell, course, ...e }) => e),
  goals: courses.map((c) => ({ offeringId: c.offering, minutes: 160 })),
  active: true,
  id: planId,
  revision: 1,
  pattern,
};
// Resolve the existing class in JSON in SQL; keep the snapshot identical to the real plan.
emit(
  `INSERT INTO calendar_publications(center,id,plan_id,year_id,title,plan_revision,plan_snapshot,starts_on,ends_on,timezone,actor_id,reason,published_at) VALUES('school',${q(publicationId)},${q(planId)},${q(year)},'برنامهٔ چهار هفته‌ای دهم شبکه',1,(SELECT ${json(publicPlan)} || jsonb_build_object('classIds',jsonb_build_array(id),'entries',(SELECT jsonb_agg(e || jsonb_build_object('classId',id)) FROM jsonb_array_elements(${json(publicPlan.entries)}) e)) FROM education_classes WHERE center='school' AND year_id=${q(year)} AND code='۱۱۰۱'),${q(rangeStart)},${q(rangeEnd)},'Asia/Tehran',${user("manager")},'سناریوی نمایشی برای بازبینی رابط با دادهٔ کامل',${q(ts(add(rangeStart, -1), 960))})`,
);
const sessions = [];
for (let week = 0; week < 4; week++)
  for (const e of entries) {
    const date = add(rangeStart, week * 7 + e.day),
      slot = slots.find((s) => s.id === e.slotIds[0]),
      id = uid();
    const cancelled = week === 1 && e.day === 3 && e.bell === 1;
    const state = cancelled ? "cancelled" : "scheduled";
    const snapshot = {
      entryId: e.id,
      date,
      startMinute: slot.startMinute,
      endMinute: slot.endMinute,
      teachingMinutes: 80,
      classTitle: "دهم شبکه",
      offeringTitle: e.course.title,
      spaceTitle: "کارگاه رایانه ۱",
      instructorTitles: [e.course.teacher[1]],
      lessonKind: e.lessonKind,
      status: cancelled ? "cancelled" : "ready",
      skipReason: "",
      participants: 10,
      blockers: [],
      warnings: [],
    };
    emit(
      `INSERT INTO calendar_published_sessions(center,id,publication_id,year_id,entry_id,offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,state,snapshot) VALUES('school',${q(id)},${q(publicationId)},${q(year)},${q(e.id)},${q(e.course.offering)},${classId},${q(space)},${q(date)},${slot.startMinute},${slot.endMinute},80,${q(ts(date, slot.startMinute))},${q(ts(date, slot.endMinute))},${q(e.lessonKind)},${q(state)},${json(snapshot)})`,
    );
    emit(
      `INSERT INTO calendar_published_instructors(center,session_id,year_id,instructor_id,account_id) VALUES('school',${q(id)},${q(year)},${q(e.course.instructor)},${user(e.course.teacher[0])})`,
    );
    for (const [username] of students)
      emit(
        `INSERT INTO calendar_published_students VALUES('school',${q(id)},${user(username)})`,
      );
    if (!cancelled) {
      for (const [resource, key] of [
        ["class", null],
        ["space", q(space)],
        ["instructor", q(e.course.instructor)],
        ...students.map(([u]) => ["student", user(u) + "::text"]),
      ]) {
        const expr =
          resource === "class"
            ? classId + "::text"
            : resource === "space" || resource === "instructor"
              ? key
              : key;
        emit(
          `INSERT INTO calendar_reservations(center,session_id,kind,resource_key,starts_at,ends_at) VALUES('school',${q(id)},${q(resource)},${expr},${q(ts(date, slot.startMinute))},${q(ts(date, slot.endMinute))})`,
        );
      }
    }
    const past = date < today;
    const draft = past && date === add(today, -1) && e.bell === 1;
    const notHeld = past && week === 0 && e.day === 4 && e.bell === 1;
    if (past && !cancelled) {
      emit(
        `INSERT INTO attendance_registers(center,session_id,revision,state,outcome,updated_at) VALUES('school',${q(id)},${draft ? 1 : 2},${q(draft ? "draft" : "finalized")},${q(draft ? "" : notHeld ? "not_held" : "held")},${q(ts(date, slot.endMinute + 10))})`,
      );
      const marks = [];
      for (const [i, [username, name]] of students.entries()) {
        const v = (i + week + e.day + e.bell) % 13;
        const status = notHeld
          ? "unmarked"
          : v === 0
            ? "absent"
            : v === 1
              ? "late"
              : v === 2
                ? "excused"
                : "present";
        const late = status === "late" ? 10 + (i % 3) * 5 : 0;
        marks.push({
          accountId: null,
          studentName: name,
          status,
          lateMinutes: late,
          note:
            status === "absent"
              ? "غیبت ثبت‌شده در سناریوی نمایشی"
              : status === "late"
                ? "ورود با تأخیر؛ دادهٔ نمایشی"
                : "",
        });
        emit(
          `INSERT INTO attendance_marks(center,session_id,account_id,student_name,status,late_minutes,note) VALUES('school',${q(id)},${user(username)},${q(name)},${q(status)},${late},${q(marks.at(-1).note)})`,
        );
      }
      emit(
        `INSERT INTO attendance_events(center,session_id,actor_id,action,reason,revision,changes,created_at) VALUES('school',${q(id)},${user(e.course.teacher[0])},${q(draft ? "save" : "finalize")},'دادهٔ نمایشی برای بازبینی دفتر حضور',${draft ? 1 : 2},(SELECT coalesce(jsonb_agg(jsonb_build_object('name',m.student_name,'before',jsonb_build_object('accountId',m.account_id,'status','unmarked','lateMinutes',0,'note',''),'after',jsonb_build_object('accountId',m.account_id,'status',m.status,'lateMinutes',m.late_minutes,'note',m.note)) ORDER BY m.account_id),'[]'::jsonb) FROM attendance_marks m WHERE m.center='school' AND m.session_id=${q(id)}),${q(ts(date, slot.endMinute + 10))})`,
      );
    }
    sessions.push({ id, date, course: e.course.offering, state });
  }
const activities = [];
function activity(
  c,
  {
    title,
    kind = "assignment",
    module = 0,
    opens,
    due,
    allowLate = true,
    graded = false,
    future = false,
    taskIndex = 0,
  },
) {
  const created = future ? today : opens;
  const id = uid(),
    body =
      kind === "assignment"
        ? `در این فعالیت، آموخته‌های درس ${c.title} را در یک نمونهٔ عملی اجرا کنید. مراحل کار، نتیجه و نکته‌های اصلاحی را به زبان خودتان بنویسید. این فعالیت صرفاً برای نمایش رابط سامانه ساخته شده است.`
        : `ارزیابی ${module ? "پودمان " + module : "کلاسی"} درس ${c.title}؛ نمره و بازخورد زیر دادهٔ نمایشی هستند.`;
  emit(
    `INSERT INTO learning_activities(center,id,offering_id,title,body,kind,module_index,module_title,opens_at,due_at,audience_on,timezone,max_score,weight,allow_late,actor_id,created_at) VALUES('school',${q(id)},${q(c.offering)},${q(title)},${q(body)},${q(kind)},${module},${q(module ? c.modules[module - 1] : "")},${q(ts(opens, 480))},${q(ts(due, 1080))},${q(opens)},'Asia/Tehran',2000,1,${allowLate},${user(c.teacher[0])},${q(ts(created, 480))})`,
  );
  for (const [username, name] of students)
    emit(
      `INSERT INTO learning_audience VALUES('school',${q(id)},${user(username)},${q(name)})`,
    );
  if (kind === "assignment" && taskIndex === 0) {
    const file = uid();
    emit(
      `INSERT INTO learning_files(center,id,activity_id,owner_id,name,mime,data) VALUES('school',${q(file)},${q(id)},${user(c.teacher[0])},'راهنمای تمرین.txt','text/plain',convert_to(${q("راهنمای نمایشی: مراحل اجرا، ابزار موردنیاز، نتیجه و خطاهای احتمالی را ثبت کنید.")},'UTF8'))`,
    );
    emit(
      `INSERT INTO learning_activity_files(center,activity_id,file_id) VALUES('school',${q(id)},${q(file)})`,
    );
  }
  emit(
    `UPDATE learning_activities SET state='published',revision=2 WHERE center='school' AND id=${q(id)}`,
  );
  emit(
    `INSERT INTO learning_events(center,activity_id,actor_id,action,reason,payload,created_at) VALUES('school',${q(id)},${user(c.teacher[0])},'publish','سناریوی نمایشی با مخاطبان ثابت',${json({ demo: true })},${q(ts(created, 480))})`,
  );
  if (!future)
    for (const [i, [username]] of students.entries()) {
      const submitted =
        kind === "assignment" && (taskIndex === 0 ? i < 7 : i < 4);
      const late = submitted && taskIndex === 0 && i >= 5;
      if (submitted)
        emit(
          `INSERT INTO learning_submissions(center,activity_id,account_id,version,body,submitted_at,late) VALUES('school',${q(id)},${user(username)},1,${q("مراحل تمرین را اجرا کردم و نتیجه را با توضیح روش کار آماده کردم. این متن تحویل نمایشی است.")},${q(ts(late ? add(due, 1) : add(opens, 1), late ? 540 : 900))},${late})`,
        );
      if (submitted && taskIndex === 0 && i < 2) {
        const file = uid();
        emit(
          `INSERT INTO learning_files(center,id,activity_id,owner_id,name,mime,data) VALUES('school',${q(file)},${q(id)},${user(username)},'گزارش تمرین.txt','text/plain',convert_to(${q("گزارش نمایشی هنرجو: مراحل انجام تمرین و نتیجهٔ اجرا ثبت شد.")},'UTF8'))`,
        );
        emit(
          `INSERT INTO learning_submission_files(center,activity_id,account_id,version,file_id) VALUES('school',${q(id)},${user(username)},1,${q(file)})`,
        );
      }
      if (graded || (taskIndex === 0 && i < 6)) {
        const published = graded ? !(module === 5 && i === 9) : i < 5;
        const status = graded && i === 8 ? "exempt" : "scored";
        const score =
          status === "exempt"
            ? 0
            : i === 0 && module === 0
              ? 0
              : Math.min(2000, 1200 + ((i * 73 + module * 91) % 801));
        const stamp = ts(add(today, -1), 1100);
        emit(
          `INSERT INTO learning_reviews(center,activity_id,account_id,revision,submission_version,status,score,feedback,actor_id,created_at,released_at) VALUES('school',${q(id)},${user(username)},1,${submitted ? 1 : 0},${q(status)},${score},${q(published ? "روند کار مناسب است؛ در بخش مستندسازی و دقت اجرای مراحل بیشتر تمرین کنید." : "پیش‌نویس خصوصی بازبینی؛ هنوز برای هنرجو منتشر نشده است.")},${user(c.teacher[0])},${q(stamp)},${published ? q(stamp) : "NULL"})`,
        );
      }
    }
  activities.push({ id, offering: c.offering, title, module });
}
for (const c of courses) {
  activity(c, {
    title: "تمرین عملی: " + c.title,
    opens: add(today, -8),
    due: add(today, -2),
    taskIndex: 0,
  });
  activity(c, {
    title: "تکلیف هفتهٔ جاری: " + c.title,
    opens: add(today, -2),
    due: add(today, 3),
    taskIndex: 1,
  });
  activity(c, {
    title: "آمادگی جلسهٔ آینده: " + c.title,
    opens: add(today, 2),
    due: add(today, 8),
    future: true,
    taskIndex: 2,
  });
  if (c.modules.length)
    for (let m = 1; m <= 5; m++)
      activity(c, {
        title: `ارزیابی ${c.modules[m - 1]} — ${c.title}`,
        kind: "assessment",
        module: m,
        opens: add(today, -(m * 4 + 10)),
        due: add(today, -(m * 4 + 9)),
        graded: true,
      });
  else
    activity(c, {
      title: "ارزشیابی کلاسی: " + c.title,
      kind: "assessment",
      opens: add(today, -10),
      due: add(today, -9),
      graded: true,
    });
}
const manifest = {
  name: "coherent-school-v1",
  center: "school",
  today,
  year,
  track,
  grade,
  period,
  teachers,
  students,
  courses: courses.map(({ teacher, ...c }) => c),
  patternId,
  planId,
  publicationId,
  rangeStart,
  rangeEnd,
  sessions,
  activities,
};
emit(
  `INSERT INTO demo_scenarios(name,manifest) VALUES('coherent-school-v1',${json(manifest)})`,
);
emit("COMMIT");
fs.writeFileSync(out, sql.join("\n") + "\n");
fs.writeFileSync(out + ".json", JSON.stringify(manifest, null, 2));
console.log(
  JSON.stringify({
    sql: out,
    teachers: teachers.length,
    students: students.length,
    courses: courses.length,
    sessions: sessions.length,
    activities: activities.length,
    rangeStart,
    rangeEnd,
  }),
);

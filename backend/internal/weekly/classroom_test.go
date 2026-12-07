package weekly

import (
	"arezo/internal/classroom"
	"context"
	"database/sql"
	"testing"
)

func testClassroomSessionBridge(t *testing.T, db *sql.DB, c, off string, teacher, student []byte) {
	t.Helper()
	s := classroom.Service{Repository: classroom.Postgres{DB: db}}
	ctx := context.Background()
	course, e := s.Course(ctx, teacher, c, off)
	if e != nil || !course.Staff || !course.CanAssign || !course.CanGrade {
		t.Fatal(course, e)
	}
	lessons, e := s.Sessions(ctx, teacher, c, off, 1)
	if e != nil || lessons.Total != 1 || !lessons.Items[0].CanAttend {
		t.Fatal(lessons, e)
	}
	lessons, e = s.Sessions(ctx, student, c, off, 1)
	if e != nil || lessons.Total != 1 || lessons.Items[0].CanAttend {
		t.Fatal(lessons, e)
	}
}

package migrations

import (
	"context"
	"database/sql"
	_ "embed"
	"fmt"
)

//go:embed 001_identity.sql
var identity string

//go:embed 002_membership_history.sql
var membershipHistory string

//go:embed 003_member_access.sql
var memberAccess string

//go:embed 004_group_access.sql
var groupAccess string

//go:embed 005_mobile.sql
var mobile string

//go:embed 006_mobile_invitations.sql
var invitations string

//go:embed 007_permissions.sql
var permissions string

//go:embed 008_custom_roles.sql
var customRoles string

//go:embed 009_site_content.sql
var siteContent string

//go:embed 010_question_authoring.sql
var questionAuthoring string

//go:embed 011_exam_publication.sql
var examPublication string

//go:embed 012_exam_scoring.sql
var examScoring string

//go:embed 013_education_foundation.sql
var educationFoundation string

//go:embed 014_course_structure.sql
var courseStructure string

//go:embed 015_instructor_availability.sql
var instructorAvailability string

//go:embed 016_spaces_and_teaching.sql
var spacesAndTeaching string

//go:embed 017_record_deletion.sql
var recordDeletion string

//go:embed 018_student_enrollment.sql
var studentEnrollment string

//go:embed 019_guardian_relationships.sql
var guardianRelationships string

//go:embed demo.sql
var demo string

//go:embed 020_exam_education_audience.sql
var examEducationAudience string

//go:embed 021_calendar_blackouts.sql
var calendarBlackouts string

//go:embed 022_session_drafts.sql
var sessionDrafts string

//go:embed 023_bell_patterns.sql
var bellPatterns string

//go:embed 024_weekly_plans.sql
var weeklyPlans string

//go:embed 025_schedule_publication.sql
var schedulePublication string

//go:embed 026_session_attendance.sql
var sessionAttendance string

//go:embed 027_session_changes.sql
var sessionChanges string

//go:embed 028_classroom_learning.sql
var classroomLearning string

//go:embed 029_student_reports.sql
var studentReports string

//go:embed 030_question_formats.sql
var questionFormats string

//go:embed 031_question_references.sql
var questionReferences string

//go:embed 033_exam_builder.sql
var examBuilder string

//go:embed 032_question_word.sql
var questionWord string

//go:embed 034_exam_attempts.sql
var examAttempts string

//go:embed 035_attempt_history.sql
var attemptHistory string

//go:embed 036_exam_marking.sql
var examMarking string

//go:embed 037_marking_review_appeals.sql
var markingReviewAppeals string

//go:embed 038_marking_regrade.sql
var markingRegrade string

//go:embed 039_question_presentations.sql
var questionPresentations string

//go:embed 040_release_rubrics.sql
var releaseRubrics string

//go:embed 041_attempt_groups.sql
var attemptGroups string

//go:embed 042_instructor_preferences.sql
var instructorPreferences string

//go:embed 043_attendance_notification_outbox.sql
var attendanceNotificationOutbox string

//go:embed 044_notification_center.sql
var notificationCenter string

//go:embed 045_sms_sender.sql
var smsSender string

//go:embed 046_sms_otp_revision.sql
var smsOTPRevision string

//go:embed 047_tasks.sql
var tasks string

//go:embed 048_tuition.sql
var tuition string

//go:embed 049_attendance_lead.sql
var attendanceLead string

//go:embed 050_message_approval.sql
var messageApproval string

//go:embed 051_question_privacy.sql
var questionPrivacy string

//go:embed 052_center_sites.sql
var centerSites string

//go:embed 053_site_messages.sql
var siteMessages string

//go:embed 054_question_version_sharing.sql
var versionSharing string

//go:embed 055_notification_work_queue.sql
var notificationWorkQueue string

//go:embed 056_instructor_availability_submissions.sql
var instructorAvailabilitySubmissions string

//go:embed 057_academy_courses.sql
var academyCourses string

//go:embed 058_academy_session_pricing.sql
var academySessionPricing string

//go:embed 059_role_defaults.sql
var roleDefaults string

//go:embed 060_center_accounts.sql
var centerAccounts string

//go:embed 061_academy_bulk_enrollment_requests.sql
var academyBulkEnrollmentRequests string

//go:embed 062_split_legacy_center_accounts.sql
var splitLegacyCenterAccounts string

//go:embed 063_exam_schedules.sql
var examSchedules string

//go:embed 064_user_profile.sql
var userProfile string

//go:embed 065_push_subscriptions.sql
var pushSubscriptions string

//go:embed 066_negaresh_sms_templates.sql
var negareshSmsTemplates string

//go:embed 067_shared_files.sql
var sharedFiles string

//go:embed 068_backup.sql
var backupSystem string

//go:embed 069_sms_manage_grantable.sql
var smsManageGrantable string

//go:embed 070_online_class.sql
var onlineClass string

//go:embed 071_online_class_recording.sql
var onlineClassRecording string

//go:embed 072_academy_tuition.sql
var academyTuition string

//go:embed 073_auth_rate_limits.sql
var authRateLimits string

//go:embed 074_tasks_workflow.sql
var tasksWorkflow string

//go:embed 075_permissions_implemented_flags.sql
var permissionsImplementedFlags string

//go:embed 076_remove_unbuilt_permissions.sql
var removeUnbuiltPermissions string

func Apply(ctx context.Context, db *sql.DB, seed bool) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext('arezo.migrations'))"); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "CREATE TABLE IF NOT EXISTS schema_versions(version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"); err != nil {
		return err
	}
	for i, script := range []string{identity, membershipHistory, memberAccess, groupAccess, mobile, invitations, permissions, customRoles, siteContent, questionAuthoring, examPublication, examScoring, educationFoundation, courseStructure, instructorAvailability, spacesAndTeaching, recordDeletion, studentEnrollment, guardianRelationships, examEducationAudience, calendarBlackouts, sessionDrafts, bellPatterns, weeklyPlans, schedulePublication, sessionAttendance, sessionChanges, classroomLearning, studentReports, questionFormats, questionReferences, questionWord, examBuilder, examAttempts, attemptHistory, examMarking, markingReviewAppeals, markingRegrade, questionPresentations, releaseRubrics, attemptGroups, instructorPreferences, attendanceNotificationOutbox, notificationCenter, smsSender, smsOTPRevision, tasks, tuition, attendanceLead, messageApproval, questionPrivacy, centerSites, siteMessages, versionSharing, notificationWorkQueue, instructorAvailabilitySubmissions, academyCourses, academySessionPricing, roleDefaults, centerAccounts, academyBulkEnrollmentRequests, splitLegacyCenterAccounts, examSchedules, userProfile, pushSubscriptions, negareshSmsTemplates, sharedFiles, backupSystem, smsManageGrantable, onlineClass, onlineClassRecording, academyTuition, authRateLimits, tasksWorkflow, permissionsImplementedFlags, removeUnbuiltPermissions} {
		var present bool
		if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM schema_versions WHERE version=$1)", i+1).Scan(&present); err != nil {
			return err
		}
		if present {
			continue
		}
		if _, err = tx.ExecContext(ctx, script); err != nil {
			return fmt.Errorf("migration %d: %w", i+1, err)
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO schema_versions(version) VALUES($1)", i+1); err != nil {
			return err
		}
	}
	if seed {
		if _, err = tx.ExecContext(ctx, demo); err != nil {
			return err
		}
	}
	return tx.Commit()
}

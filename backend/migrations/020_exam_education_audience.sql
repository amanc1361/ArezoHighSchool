-- One live audience resolver for preview, publication and student catalog.
CREATE FUNCTION exam_audience_members(exam_center text, config jsonb)
RETURNS TABLE(account_id bigint,username text,display_name text,sources text[])
LANGUAGE sql STABLE AS $$
 WITH candidates AS (
 SELECT m.account_id,a.username,a.display_name,
 a.username IN(SELECT jsonb_array_elements_text(coalesce(nullif(config->'users','null'::jsonb),'[]'::jsonb))) direct,
 EXISTS(SELECT FROM candidate_group_members gm JOIN candidate_groups g ON g.center=gm.center AND g.id=gm.group_id WHERE gm.center=m.center AND gm.account_id=m.account_id AND g.deleted_at IS NULL AND gm.group_id::text IN(SELECT jsonb_array_elements_text(coalesce(nullif(config->'groups','null'::jsonb),'[]'::jsonb)))) grouped,
 EXISTS(SELECT FROM student_enrollments e JOIN education_years y ON y.center=e.center AND y.id=e.year_id
 JOIN student_class_memberships cm ON cm.center=e.center AND cm.enrollment_id=e.id
 JOIN education_classes k ON k.center=cm.center AND k.id=cm.class_id
 WHERE e.center=m.center AND e.account_id=m.account_id AND e.year_id::text=config->>'yearId'
 AND e.deleted_at IS NULL AND y.deleted_at IS NULL AND y.active AND cm.deleted_at IS NULL AND k.deleted_at IS NULL AND k.active
 AND left(config->>'opensLocal',10)::date BETWEEN e.starts_on AND e.ends_on
 AND left(config->>'opensLocal',10)::date BETWEEN cm.starts_on AND cm.ends_on
 AND k.id::text IN(SELECT jsonb_array_elements_text(coalesce(nullif(config->'classes','null'::jsonb),'[]'::jsonb)))) classroom,
 EXISTS(SELECT FROM student_enrollments e JOIN education_years y ON y.center=e.center AND y.id=e.year_id
 JOIN student_unit_selections u ON u.center=e.center AND u.enrollment_id=e.id
 JOIN education_offerings o ON o.center=u.center AND o.id=u.offering_id
 JOIN education_periods ep ON ep.center=o.center AND ep.id=o.period_id
 JOIN student_class_memberships cm ON cm.center=u.center AND cm.id=u.membership_id
 JOIN education_classes k ON k.center=cm.center AND k.id=cm.class_id
 WHERE e.center=m.center AND e.account_id=m.account_id AND e.year_id::text=config->>'yearId'
 AND e.deleted_at IS NULL AND y.deleted_at IS NULL AND y.active AND u.deleted_at IS NULL AND cm.deleted_at IS NULL AND k.deleted_at IS NULL AND k.active AND o.deleted_at IS NULL AND o.active
 AND left(config->>'opensLocal',10)::date BETWEEN e.starts_on AND e.ends_on
 AND left(config->>'opensLocal',10)::date BETWEEN cm.starts_on AND cm.ends_on
 AND left(config->>'opensLocal',10)::date BETWEEN u.starts_on AND u.ends_on
 AND ep.deleted_at IS NULL AND left(config->>'opensLocal',10)::date BETWEEN ep.starts_on AND ep.ends_on
 AND o.id::text IN(SELECT jsonb_array_elements_text(coalesce(nullif(config->'offerings','null'::jsonb),'[]'::jsonb)))) offering
 FROM memberships m JOIN accounts a ON a.id=m.account_id JOIN centers c ON c.slug=m.center
 JOIN roles r ON r.code=m.role
 WHERE m.center=exam_center AND m.deleted_at IS NULL AND m.active AND m.role='student' AND r.deleted_at IS NULL
 AND (NOT c.candidate_groups_enabled OR EXISTS(SELECT FROM member_feature_decisions d WHERE d.center=m.center AND d.account_id=m.account_id AND d.code='exam.participate' AND d.reason IN('group','individual-allow')))
 ) SELECT account_id,username,display_name,array_remove(ARRAY[CASE WHEN direct THEN 'user' END,CASE WHEN grouped THEN 'group' END,CASE WHEN classroom THEN 'class' END,CASE WHEN offering THEN 'offering' END],NULL) FROM candidates WHERE direct OR grouped OR classroom OR offering;
$$;

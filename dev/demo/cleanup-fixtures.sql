\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply false
\endif
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('arezo.coherent-demo'));
CREATE TEMP TABLE demo_remove(table_oid oid,row_tid tid,PRIMARY KEY(table_oid,row_tid));
INSERT INTO demo_remove SELECT tableoid,ctid FROM education_years WHERE center='school' AND deleted_at IS NOT NULL AND title ~ '^سال (بررسی مودال|پذیرش حذف|پذیرش دبیر|ثبت‌نام|خانواده|منابع) ';
INSERT INTO demo_remove SELECT tableoid,ctid FROM education_catalog WHERE center='school' AND ((title ~ '^(درس پذیرش|طراحی پایه|مبانی هنر|رشته|گرافیک|پایه پذیرش|پایه ثبت‌نام|پایه حذف|پایه خانواده|رنگ) ' AND title ~ '[0-9a-f]{8}( اصلاح)?$') OR title='پایهٔ بررسی مودال');
INSERT INTO demo_remove SELECT tableoid,ctid FROM education_resource_definitions WHERE center='school' AND code ~ '^[0-9a-f]{8}$' AND title ~ ' (1ab64c61|1e17ba75|4cca203d|501a98e1|7cd54d33|57ea08b6|6af915f3|d8960bf1|f090f2ed|278b4ca0|2edeaebb|3d9f3def|816df959|90500106|a6b5427d|fbd372e6)$';
INSERT INTO demo_remove SELECT tableoid,ctid FROM accounts WHERE username ~ '^(browser|invite)[0-9]+$' AND display_name IN('پذیرش آزمایشی','هنرجوی آزمایشی');
INSERT INTO demo_remove SELECT tableoid,ctid FROM exams WHERE center='school' AND content->>'title' LIKE 'آزمون پذیرش %';
DO $$ DECLARE fk record;conditions text;changed bigint;added bigint;BEGIN
 LOOP changed:=0;
 INSERT INTO demo_remove SELECT q.tableoid,q.ctid FROM questions q WHERE EXISTS(SELECT FROM question_versions v JOIN demo_remove d ON d.table_oid=v.tableoid AND d.row_tid=v.ctid WHERE v.center=q.center AND v.question_id=q.id) AND NOT EXISTS(SELECT FROM question_versions v WHERE v.center=q.center AND v.question_id=q.id AND NOT EXISTS(SELECT FROM demo_remove d WHERE d.table_oid=v.tableoid AND d.row_tid=v.ctid)) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS added=ROW_COUNT;changed:=changed+added;
 FOR fk IN SELECT * FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace LOOP
 SELECT string_agg(format('c.%I=p.%I',ca.attname,pa.attname),' AND ' ORDER BY keys.n) INTO conditions
 FROM unnest(fk.conkey,fk.confkey) WITH ORDINALITY AS keys(cnum,pnum,n)
 JOIN pg_attribute ca ON ca.attrelid=fk.conrelid AND ca.attnum=keys.cnum
 JOIN pg_attribute pa ON pa.attrelid=fk.confrelid AND pa.attnum=keys.pnum;
 EXECUTE format('INSERT INTO demo_remove SELECT c.tableoid,c.ctid FROM %s c JOIN %s p ON %s JOIN demo_remove d ON d.table_oid=p.tableoid AND d.row_tid=p.ctid ON CONFLICT DO NOTHING',fk.conrelid::regclass,fk.confrelid::regclass,conditions);
 GET DIAGNOSTICS added=ROW_COUNT;changed:=changed+added;
 END LOOP;
 EXIT WHEN changed=0;
 END LOOP;
 IF EXISTS(SELECT FROM demo_remove d JOIN education_years y ON d.table_oid=y.tableoid AND d.row_tid=y.ctid WHERE y.title='سال تحصیلی ۱۴۰۵-۱۴۰۶') OR EXISTS(SELECT FROM demo_remove d JOIN education_catalog c ON d.table_oid=c.tableoid AND d.row_tid=c.ctid WHERE c.code IN('123032','2323','1011')) OR EXISTS(SELECT FROM demo_remove d JOIN education_classes c ON d.table_oid=c.tableoid AND d.row_tid=c.ctid WHERE c.code='۱۱۰۱') THEN RAISE EXCEPTION 'cleanup overlaps preserved records';END IF;
END $$;
DO $$ BEGIN
 IF EXISTS(SELECT FROM questions q JOIN question_versions v ON v.center=q.center AND v.question_id=q.id AND v.version=q.current_version JOIN demo_remove d ON d.table_oid=v.tableoid AND d.row_tid=v.ctid WHERE NOT EXISTS(SELECT FROM demo_remove z WHERE z.table_oid=q.tableoid AND z.row_tid=q.ctid)) THEN RAISE EXCEPTION 'mixed question history needs manual review';END IF;
 IF EXISTS(SELECT FROM exam_questions eq JOIN demo_remove d ON d.table_oid=eq.tableoid AND d.row_tid=eq.ctid JOIN exams e ON e.center=eq.center AND e.id=eq.exam_id WHERE NOT EXISTS(SELECT FROM demo_remove z WHERE z.table_oid=e.tableoid AND z.row_tid=e.ctid)) THEN RAISE EXCEPTION 'nonfixture exam depends on fixture question';END IF;
END $$;
SELECT table_oid::regclass AS relation,count(*) AS fixture_rows FROM demo_remove GROUP BY table_oid ORDER BY 1;
\if :apply
-- Operator-only, transaction-local reset of explicitly identified demo history.
-- FK closure above plus the full orphan check below prevents dangling references.
SET LOCAL session_replication_role=replica;
DO $$ DECLARE r record;BEGIN FOR r IN SELECT DISTINCT table_oid FROM demo_remove LOOP EXECUTE format('DELETE FROM %s t USING demo_remove d WHERE t.tableoid=d.table_oid AND t.ctid=d.row_tid',r.table_oid::regclass);END LOOP;END $$;
SET LOCAL session_replication_role=origin;
DO $$ DECLARE fk record;conditions text;nonnull text;broken boolean;BEGIN
 FOR fk IN SELECT * FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace LOOP
 SELECT string_agg(format('c.%I=p.%I',ca.attname,pa.attname),' AND ' ORDER BY keys.n),string_agg(format('c.%I IS NOT NULL',ca.attname),' AND ' ORDER BY keys.n) INTO conditions,nonnull
 FROM unnest(fk.conkey,fk.confkey) WITH ORDINALITY AS keys(cnum,pnum,n) JOIN pg_attribute ca ON ca.attrelid=fk.conrelid AND ca.attnum=keys.cnum JOIN pg_attribute pa ON pa.attrelid=fk.confrelid AND pa.attnum=keys.pnum;
 EXECUTE format('SELECT EXISTS(SELECT FROM %s c WHERE %s AND NOT EXISTS(SELECT FROM %s p WHERE %s))',fk.conrelid::regclass,nonnull,fk.confrelid::regclass,conditions) INTO broken;
 IF broken THEN RAISE EXCEPTION 'orphan after cleanup: %',fk.conname;END IF;
 END LOOP;
END $$;
COMMIT;
\else
ROLLBACK;
\endif

CREATE TABLE education_resource_definitions (
 center text REFERENCES centers NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('space-type','equipment')),code text NOT NULL,title text NOT NULL,
 active boolean NOT NULL DEFAULT true,revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(center,id),UNIQUE(center,id,kind),UNIQUE(center,kind,code)
);
CREATE TABLE education_spaces (
 center text NOT NULL REFERENCES centers,id uuid NOT NULL DEFAULT gen_random_uuid(),
 code text NOT NULL,title text NOT NULL,kind_id uuid NOT NULL,
 kind text NOT NULL DEFAULT 'space-type' CHECK(kind='space-type'),capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 10000),
 location text NOT NULL DEFAULT '',active boolean NOT NULL DEFAULT true,revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(center,id),UNIQUE(center,code),FOREIGN KEY(center,kind_id,kind) REFERENCES education_resource_definitions(center,id,kind)
);
CREATE TABLE education_space_equipment (
 center text NOT NULL,space_id uuid NOT NULL,equipment_id uuid NOT NULL,
 kind text NOT NULL DEFAULT 'equipment' CHECK(kind='equipment'),quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100000),
 PRIMARY KEY(center,space_id,equipment_id),FOREIGN KEY(center,space_id) REFERENCES education_spaces(center,id),
 FOREIGN KEY(center,equipment_id,kind) REFERENCES education_resource_definitions(center,id,kind)
);
CREATE TABLE education_classes (
 center text NOT NULL REFERENCES centers,id uuid NOT NULL DEFAULT gen_random_uuid(),year_id uuid NOT NULL,
 track_id uuid NOT NULL,grade_id uuid NOT NULL,code text NOT NULL,title text NOT NULL,
 track_kind text NOT NULL DEFAULT 'track' CHECK(track_kind='track'),grade_kind text NOT NULL DEFAULT 'grade' CHECK(grade_kind='grade'),
 capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 10000),active boolean NOT NULL DEFAULT true,revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(center,id),UNIQUE(center,year_id,code),UNIQUE(center,id,year_id),
 FOREIGN KEY(center,year_id) REFERENCES education_years(center,id),
 FOREIGN KEY(center,track_id,track_kind) REFERENCES education_catalog(center,id,kind),
 FOREIGN KEY(center,grade_id,grade_kind) REFERENCES education_catalog(center,id,kind)
);
ALTER TABLE education_periods ADD CONSTRAINT education_period_year_key UNIQUE(center,id,year_id);
ALTER TABLE education_instructors ADD CONSTRAINT education_instructor_year_key UNIQUE(center,id,year_id);
CREATE TABLE education_offerings (
 center text NOT NULL REFERENCES centers,id uuid NOT NULL DEFAULT gen_random_uuid(),year_id uuid NOT NULL,
 period_id uuid NOT NULL,class_id uuid NOT NULL,course_id uuid NOT NULL,
 course_kind text NOT NULL DEFAULT 'course' CHECK(course_kind='course'),
 title text NOT NULL,capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 10000),
 theory_minutes integer NOT NULL CHECK(theory_minutes>=0),practical_minutes integer NOT NULL CHECK(practical_minutes>=0),
 session_minutes integer[] NOT NULL CHECK(cardinality(session_minutes)>0),
 space_kind_id uuid NOT NULL,space_kind text NOT NULL DEFAULT 'space-type' CHECK(space_kind='space-type'),
 preferred_space_id uuid NOT NULL,active boolean NOT NULL DEFAULT true,revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(center,id),UNIQUE(center,year_id,class_id,period_id,course_id),UNIQUE(center,id,year_id),
 CHECK(theory_minutes+practical_minutes>0),
 FOREIGN KEY(center,year_id) REFERENCES education_years(center,id),
 FOREIGN KEY(center,period_id,year_id) REFERENCES education_periods(center,id,year_id),
 FOREIGN KEY(center,class_id,year_id) REFERENCES education_classes(center,id,year_id),
 FOREIGN KEY(center,course_id,course_kind) REFERENCES education_catalog(center,id,kind),
 FOREIGN KEY(center,space_kind_id,space_kind) REFERENCES education_resource_definitions(center,id,kind),
 FOREIGN KEY(center,preferred_space_id) REFERENCES education_spaces(center,id)
);
CREATE TABLE education_offering_instructors (
 center text NOT NULL,offering_id uuid NOT NULL,year_id uuid NOT NULL,instructor_id uuid NOT NULL,
 PRIMARY KEY(center,offering_id,instructor_id),
 FOREIGN KEY(center,offering_id,year_id) REFERENCES education_offerings(center,id,year_id),
 FOREIGN KEY(center,instructor_id,year_id) REFERENCES education_instructors(center,id,year_id)
);
CREATE TABLE education_offering_equipment (
 center text NOT NULL,offering_id uuid NOT NULL,equipment_id uuid NOT NULL,
 kind text NOT NULL DEFAULT 'equipment' CHECK(kind='equipment'),quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100000),
 PRIMARY KEY(center,offering_id,equipment_id),FOREIGN KEY(center,offering_id) REFERENCES education_offerings(center,id),
 FOREIGN KEY(center,equipment_id,kind) REFERENCES education_resource_definitions(center,id,kind)
);

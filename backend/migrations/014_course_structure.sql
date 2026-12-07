ALTER TABLE education_catalog ADD COLUMN branch text NOT NULL DEFAULT 'general' CHECK(branch IN ('general','technical')),
 ADD COLUMN course_type text NOT NULL DEFAULT 'annual' CHECK(course_type IN ('annual','modular')),
 ADD COLUMN track_id uuid,
 ADD COLUMN modules jsonb NOT NULL DEFAULT '[]';
ALTER TABLE education_catalog ADD CONSTRAINT course_track_fk FOREIGN KEY(center,track_id) REFERENCES education_catalog(center,id);
ALTER TABLE education_catalog ADD CONSTRAINT modular_course_shape CHECK(course_type<>'modular' OR (kind='course' AND branch='technical' AND jsonb_array_length(modules)=5));

CREATE TABLE site_center_content (
 center text PRIMARY KEY REFERENCES centers,revision bigint NOT NULL DEFAULT 1,
 draft jsonb NOT NULL,published jsonb NOT NULL
);
CREATE TABLE site_center_content_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,center text NOT NULL REFERENCES centers,
 revision bigint NOT NULL,actor text NOT NULL,action text NOT NULL,payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON site_center_content_history FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();
ALTER TABLE site_media ADD COLUMN center text NOT NULL DEFAULT 'school' REFERENCES centers;
CREATE INDEX site_media_center ON site_media(center,created_at);

CREATE FUNCTION upgrade_public_site(c jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
 IF c->'branding'->>'identity'='/assets/identity.webp' THEN c=jsonb_set(c,'{branding,identity}','"/assets/brands/arezo-header.svg"'); END IF;
 IF c->'branding'->>'logo'='/assets/logo.webp' THEN c=jsonb_set(c,'{branding,logo}','"/assets/brands/arezo-footer-desktop.svg"'); END IF;
 IF NOT (c ? 'contact') THEN c=c||'{"contact":{"phone":"","email":"","address":"","hours":""}}'::jsonb; END IF;
 IF NOT (c ? 'hero') THEN c=c||'{"hero":{"image":"","alt":""}}'::jsonb; END IF;
 IF c->'texts'->'copy37'->>'value'='ثبت در نسخهٔ نمایشی' THEN c=jsonb_set(c,'{texts,copy37,value}',to_jsonb('ارسال پیام'::text)); END IF;
 IF c->'texts'->'copy37'->>'label'='ثبت در نسخهٔ نمایشی' THEN c=jsonb_set(c,'{texts,copy37,label}',to_jsonb('ارسال پیام'::text)); END IF;
 IF c->'texts'->'copy38'->>'value'='فرم آزمایشی تکمیل شد. پیامی به دفتر ارسال نشد.' THEN c=jsonb_set(c,'{texts,copy38,value}',to_jsonb('پیام شما ثبت شد و برای دفتر مجموعه قابل پیگیری است.'::text)); END IF;
 IF c->'texts'->'copy38'->>'label'='فرم آزمایشی تکمیل شد. پیامی به دفتر ارسال نشد.' THEN c=jsonb_set(c,'{texts,copy38,label}',to_jsonb('پیام شما ثبت شد و برای دفتر مجموعه قابل پیگیری است.'::text)); END IF;
 IF c->'texts'->'copy90'->>'value'='فرم نمونهٔ ارتباط با دفتر هنرستان.' THEN c=jsonb_set(c,'{texts,copy90,value}',to_jsonb('پیام شما در صندوق دفتر هنرستان ثبت می‌شود و کد ثبت دریافت می‌کنید.'::text)); END IF;
 IF c->'texts'->'copy90'->>'label'='فرم نمونهٔ ارتباط با دفتر هنرستان.' THEN c=jsonb_set(c,'{texts,copy90,label}',to_jsonb('پیام شما در صندوق دفتر هنرستان ثبت می‌شود و کد ثبت دریافت می‌کنید.'::text)); END IF;
 IF c->'texts'->'copy91'->>'value'='فرم پیام آزمایشی' THEN c=jsonb_set(c,'{texts,copy91,value}',to_jsonb('ارسال پیام به دفتر'::text)); END IF;
 IF c->'texts'->'copy91'->>'label'='فرم پیام آزمایشی' THEN c=jsonb_set(c,'{texts,copy91,label}',to_jsonb('ارسال پیام به دفتر'::text)); END IF;
 RETURN c;
END $$;
UPDATE site_content SET draft=upgrade_public_site(draft),published=upgrade_public_site(published),revision=revision+1;
INSERT INTO site_content_history(revision,actor,action,payload) SELECT revision,'system:migration052','migration',draft FROM site_content;
DROP FUNCTION upgrade_public_site(jsonb);

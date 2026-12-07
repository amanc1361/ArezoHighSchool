import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Page } from "playwright-core";
export async function classroomFixture(page: Page) {
  assert.equal(process.env.AREZO_ISOLATED_TESTS, "true");
  assert.ok(!process.env.AREZO_TEST_WEB_URL?.includes(":3000"));
  const api = "/api/centers/school",
    suffix = randomUUID().slice(0, 8);
  const referenceDate = (
    await (await page.request.get(api + "/guardians/context")).json()
  ).today;
  const startsOn = referenceDate,
    endsOn =
      String(Number(referenceDate.slice(0, 4)) + 1) + referenceDate.slice(4);
  async function post(path: string, value: unknown) {
    const r = await page.request.post(api + "/education/" + path, {
      data: { requestId: randomUUID(), expectedRevision: 0, value },
    });
    assert.equal(r.status(), 200, await r.text());
    return r.json();
  }
  const track = await post("catalog", {
    kind: "track",
    code: suffix + "track",
    title: "رشته فنی میزکار " + suffix,
    branch: "technical",
    active: true,
  });
  const course = await post("catalog", {
    kind: "course",
    code: suffix + "course",
    title: "درس پودمانی " + suffix,
    trackId: track.id,
    branch: "technical",
    courseType: "modular",
    modules: [
      "طراحی مقدماتی",
      "رنگ‌شناسی",
      "ترکیب‌بندی",
      "اجرای اثر",
      "ارائهٔ نهایی",
    ],
    active: true,
  });
  const refs = { course };
  const grade = await post("catalog", {
    kind: "grade",
    code: suffix,
    title: "پایه میزکار " + suffix,
    active: true,
  });
  const year = await post("years", {
    title: "سال میزکار " + suffix,
    startsOn: startsOn,
    endsOn: endsOn,
    unitMinutes: 60,
    active: true,
    periods: [
      {
        id: "",
        title: "دوره میزکار",
        startsOn: startsOn,
        endsOn: endsOn,
      },
    ],
  });
  const cl = await post("classes", {
    yearId: year.id,
    trackId: track.id,
    gradeId: grade.id,
    code: suffix,
    title: "کلاس میزکار " + suffix,
    capacity: 20,
    active: true,
  });
  const ir = await page.request.put(api + "/education/instructors/roya", {
    data: {
      requestId: randomUUID(),
      expectedRevision: 0,
      value: {
        yearId: year.id,
        dailyMinutes: 240,
        weeklyMinutes: 600,
        courseIds: [refs.course.id],
        availability: Array.from({ length: 7 }, (_, day) => ({
          day,
          start: 480,
          end: 720,
        })),
        exceptions: [],
      },
    },
  });
  assert.equal(ir.status(), 200, await ir.text());
  const instructor = await ir.json();
  const kind = await post("resource-definitions", {
      kind: "space-type",
      code: suffix,
      title: "نوع فضای میزکار " + suffix,
      active: true,
    }),
    space = await post("spaces", {
      code: suffix,
      title: "فضای میزکار " + suffix,
      kindId: kind.id,
      capacity: 20,
      location: "",
      equipment: [],
      active: true,
    });
  const offering = await post("offerings", {
    yearId: year.id,
    periodId: year.periods[0].id,
    classId: cl.id,
    courseId: refs.course.id,
    title: "درس میزکار " + suffix,
    capacity: 20,
    theoryMinutes: 360,
    practicalMinutes: 0,
    sessionMinutes: [60],
    spaceKindId: kind.id,
    spaceId: space.id,
    instructors: [{ id: instructor.id }],
    equipment: [],
    active: true,
  });
  const privateNote = "PRIVATE_GUARDIAN_NOTE_" + suffix;
  const create = await page.request.post(api + "/enrollment", {
    data: {
      requestId: randomUUID(),
      expectedRevision: 0,
      value: {
        yearId: year.id,
        username: "sara",
        trackId: track.id,
        gradeId: grade.id,
        startsOn: startsOn,
        endsOn: endsOn,
        note: privateNote,
      },
    },
  });
  assert.equal(create.status(), 200, await create.text());
  let profile = await create.json();
  let r = await page.request.post(
    api + "/enrollment/" + profile.id + "/classes",
    {
      data: {
        requestId: randomUUID(),
        expectedRevision: profile.revision,
        value: {
          classId: cl.id,
          startsOn: startsOn,
          endsOn: endsOn,
        },
      },
    },
  );
  assert.equal(r.status(), 200, await r.text());
  profile = await r.json();
  r = await page.request.post(api + "/enrollment/" + profile.id + "/units", {
    data: {
      requestId: randomUUID(),
      expectedRevision: profile.revision,
      value: {
        membershipId: profile.classes[0].id,
        offeringId: offering.id,
        startsOn: startsOn,
        endsOn: endsOn,
      },
    },
  });
  assert.equal(r.status(), 200, await r.text());

  return { offering, year, course, referenceDate };
}

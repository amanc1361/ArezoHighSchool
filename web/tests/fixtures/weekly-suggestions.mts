import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {Page} from "playwright-core";
import {educationReferences} from "./education.mts";
export async function weeklySuggestionsFixture(page:Page,options:{extraSlots?:boolean}={}){
 assert.equal(process.env.AREZO_ISOLATED_TESTS,"true");
 assert.ok(["http://127.0.0.1:3123","http://127.0.0.1:3124","http://127.0.0.1:3125","http://127.0.0.1:3126"].includes(process.env.AREZO_TEST_WEB_URL||""));
 const api="/api/centers/school",suffix=randomUUID().slice(0,8);
      const referenceDate = (
        await (await page.request.get(api + "/guardians/context")).json()
      ).today;
      const startsOn = referenceDate.slice(0, 4) + "-01-01",
        endsOn = referenceDate.slice(0, 4) + "-12-31";
      async function post(path: string, value: unknown) {
        const r = await page.request.post(api + "/education/" + path, {
          data: { requestId: randomUUID(), expectedRevision: 0, value },
        });
        assert.equal(r.status(), 200, await r.text());
        return r.json();
      }
      const refs = await educationReferences(page.request),
        track = (
          await (
            await page.request.get(
              api + "/education/catalog?kind=track&id=" + refs.course.trackId,
            )
          ).json()
        ).items[0];
      const grade = await post("catalog", {
        kind: "grade",
        code: suffix,
        title: "پایه خانواده " + suffix,
        active: true,
      });
      const year = await post("years", {
        title: "سال خانواده " + suffix,
        startsOn: startsOn,
        endsOn: endsOn,
        unitMinutes: 60,
        active: true,
        periods: [
          {
            id: "",
            title: "دوره خانواده",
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
        title: "کلاس خانواده " + suffix,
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
          title: "نوع فضای خانواده " + suffix,
          active: true,
        }),
        space = await post("spaces", {
          code: suffix,
          title: "فضای خانواده " + suffix,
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
        title: "درس خانواده " + suffix,
        capacity: 20,
        theoryMinutes: 360,
        practicalMinutes: 0,
        sessionMinutes: [60, 120],
        spaceKindId: kind.id,
        spaceId: space.id,
        instructors: [{ id: instructor.id }],
        equipment: [],
        active: true,
      });
      const shiftId = randomUUID(),
        sat = randomUUID(),
        sun = randomUUID(),
        mon = randomUUID();
      const patternInput = {
        yearId: year.id,
        periodId: year.periods[0].id,
        title: "ساعت‌بندی جدول " + suffix,
        startsOn,
        endsOn,
        active: true,
        shifts: [{ id: shiftId, title: "صبح" }],
        slots: [
          {
            id: sat,
            shiftId,
            weekday: 6,
            title: "زنگ اول",
            kind: "teaching",
            startMinute: 480,
            endMinute: 540,
          },
          {
            id: sun,
            shiftId,
            weekday: 0,
            title: "زنگ اول",
            kind: "teaching",
            startMinute: 480,
            endMinute: 540,
          },
          {
            id: mon,
            shiftId,
            weekday: 1,
            title: "زنگ اول",
            kind: "teaching",
            startMinute: 480,
            endMinute: 540,
          },
        ],
      };
      if(options.extraSlots) {
       for(const weekday of [6,0])patternInput.slots.push({id:randomUUID(),shiftId,weekday,title:"زنگ دوم",kind:"teaching",startMinute:540,endMinute:600});
      }
      const eveningShift = randomUUID();
      patternInput.shifts.push({ id: eveningShift, title: "عصر" });
      patternInput.slots.push({
        id: randomUUID(),
        shiftId: eveningShift,
        weekday: 2,
        title: "زنگ عصر",
        kind: "teaching",
        startMinute: 840,
        endMinute: 900,
      });
      let res = await page.request.post(api + "/bell-patterns", {
        data: {
          requestId: randomUUID(),
          expectedRevision: 0,
          reason: "پیش‌نیاز جدول",
          value: patternInput,
        },
      });
      assert.equal(res.status(), 200, await res.text());
      const pattern = await res.json();

 const entry={id:randomUUID(),classId:cl.id,offeringId:offering.id,spaceId:space.id,slotIds:[sat],instructorIds:[instructor.id],lessonKind:"theory",note:""};
 const value={yearId:year.id,patternId:pattern.id,title:"پیشنهاد زمان ساختگی "+suffix,classIds:[cl.id],entries:[entry],goals:[{offeringId:offering.id,minutes:120}],active:true};
 res=await page.request.post(api+"/weekly-plans",{data:{requestId:randomUUID(),expectedRevision:0,reason:"پذیرش مستقل پیشنهاد",value}});
 assert.equal(res.status(),200,await res.text());const plan=await res.json();
 return {plan,entry,value,pattern,year,offering,instructor,sat,sun,mon,courseId:refs.course.id};
}

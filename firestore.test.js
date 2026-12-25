const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ALICE_UID = "alice_uid_123";
const BOB_UID = "bob_uid_456";

const [emulatorHost, emulatorPortStr] = (
  process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085"
).split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

function validProfilePayload(uid, ts) {
  return {
    userId: uid,
    displayName: "Kia User",
    email: "kia@example.com",
    goal: "افزایش حجم و عضله‌سازی",
    mealCount: 4,
    bodyStats: "وزن 75 کیلو، قد 178",
    preferredFoods: "تخم‌مرغ، مرغ، برنج",
    restrictions: "",
    extraNotes: "پرپروتئین و کم‌چرب",
    createdAt: ts,
    updatedAt: ts,
  };
}

function validMealPlanPayload(uid, ts) {
  return {
    userId: uid,
    goal: "افزایش حجم و عضله‌سازی",
    mealCount: 3,
    planTitle: "برنامه روزانه عضله‌سازی",
    summary: "تغذیه متعادل برای تمرین رزمی",
    dailyCalories: 2400,
    proteinTarget: "160 گرم",
    carbsTarget: "260 گرم",
    fatTarget: "70 گرم",
    hydrationTip: "حداقل 8 لیوان آب بنوشید.",
    coachTip: "پروتئین را در وعده‌های روز تقسیم کنید.",
    meals: [
      {
        mealTitle: "صبحانه",
        timeRange: "۸:۰۰",
        foods: ["۳ عدد تخم‌مرغ آب‌پز", "۲ کف دست نان سنگک"],
        calories: 550,
        proteinGrams: 35,
        carbsGrams: 55,
        fatGrams: 18,
        notes: "همراه سبزیجات تازه",
      },
    ],
    createdAt: ts,
    updatedAt: ts,
  };
}

function validProgressLogPayload(uid, ts) {
  return {
    userId: uid,
    category: "WORKOUT",
    title: "تمرین کاراته و کاتا",
    durationMinutes: 60,
    readinessScore: 86,
    weightTenthsKg: 745,
    sessionDateIso: "2026-11-19",
    notes: "تمرین عالی با تمرکز بالا",
    createdAt: ts,
    updatedAt: ts,
  };
}

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (testEnv) {
    await testEnv.clearFirestore();
  }
});

test("Unauthenticated users cannot read or write profiles or meal plans", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const ts = new Date(Date.now() - 2000);

  await assertFails(unauthDb.collection("users").doc(ALICE_UID).get());
  await assertFails(
    unauthDb.collection("users").doc(ALICE_UID).set(validProfilePayload(ALICE_UID, ts))
  );
  await assertFails(
    unauthDb.collection("users").doc(ALICE_UID).collection("mealPlans").get()
  );
  await assertFails(
    unauthDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("mealPlans")
      .doc("plan_1")
      .set(validMealPlanPayload(ALICE_UID, ts))
  );
});

test("Owner can create and partially update profile, cannot delete or inject ghost/future fields", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).set(validProfilePayload(ALICE_UID, created))
  );

  await assertSucceeds(aliceDb.collection("users").doc(ALICE_UID).get());

  // Action branch: updating dietary preferences preserves createdAt & userId
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).update({
      goal: "کاهش وزن و چربی‌سوزی",
      mealCount: 5,
      bodyStats: "وزن 72 کیلو",
      preferredFoods: "ماهی، جو دوسر",
      restrictions: "بدون قند",
      extraNotes: "اقتصادی",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Action branch: refreshing Google identity metadata on another device
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).update({
      displayName: "Kia Updated",
      email: "kia@example.com",
      photoUrl: "https://example.com/avatar.png",
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Deletion must ALWAYS fail ("هیچ چیزی حذف نشه")
  await assertFails(aliceDb.collection("users").doc(ALICE_UID).delete());

  // Immutable createdAt mutation must fail
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).update({
      createdAt: new Date(Date.now() - 200),
      updatedAt: new Date(Date.now() - 200),
    })
  );

  // Ghost field / shadow update must fail
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).update({
      isAdmin: true,
      updatedAt: new Date(Date.now() - 200),
    })
  );

  // Future timestamp spoofing must fail
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).update({
      goal: "تغذیه سالم",
      updatedAt: new Date(Date.now() + 60000),
    })
  );
});

test("Owner can create and list meal plans (even empty), cannot update or delete them", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const ts = new Date(Date.now() - 5000);

  // Empty subcollection list must succeed (no existing() inspection in allow list)
  await assertSucceeds(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("mealPlans")
      .orderBy("createdAt", "desc")
      .get()
  );

  // Valid meal plan create succeeds (no redundant `id` key)
  await assertSucceeds(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("mealPlans")
      .doc("plan_1")
      .set(validMealPlanPayload(ALICE_UID, ts))
  );

  // List query matching Kotlin repository succeeds
  await assertSucceeds(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("mealPlans")
      .orderBy("createdAt", "desc")
      .limit(50)
      .get()
  );

  // Extra `@DocumentId` id field rejected
  await assertFails(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("mealPlans")
      .doc("plan_2")
      .set({
        id: "plan_2",
        ...validMealPlanPayload(ALICE_UID, ts),
      })
  );

  // Update and delete on meal plans must ALWAYS fail
  await assertFails(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("mealPlans")
      .doc("plan_1")
      .update({ planTitle: "Modified" })
  );
  await assertFails(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("mealPlans")
      .doc("plan_1")
      .delete()
  );
});

test("Cross-user isolation: Bob cannot read or write Alice's profile or meal plans", async () => {
  const ts = new Date(Date.now() - 10000);
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore();
    await adminDb.collection("users").doc(ALICE_UID).set(validProfilePayload(ALICE_UID, ts));
    await adminDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("mealPlans")
      .doc("plan_1")
      .set(validMealPlanPayload(ALICE_UID, ts));
  });

  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  await assertFails(bobDb.collection("users").doc(ALICE_UID).get());
  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).set(validProfilePayload(BOB_UID, ts))
  );
  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).collection("mealPlans").get()
  );
  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).collection("mealPlans").doc("plan_1").get()
  );
  await assertFails(
    bobDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("mealPlans")
      .doc("plan_bob")
      .set(validMealPlanPayload(BOB_UID, ts))
  );
  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).collection("progressLogs").get()
  );
  await assertFails(
    bobDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("progressLogs")
      .doc("log_bob")
      .set(validProgressLogPayload(BOB_UID, ts))
  );
});

test("Unauthenticated users cannot read or write progressLogs", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const ts = new Date(Date.now() - 2000);

  await assertFails(
    unauthDb.collection("users").doc(ALICE_UID).collection("progressLogs").get()
  );
  await assertFails(
    unauthDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("progressLogs")
      .doc("log_1")
      .set(validProgressLogPayload(ALICE_UID, ts))
  );
});

test("Owner can create and list progressLogs (even empty), validates bounds, rejects update/delete/id", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const ts = new Date(Date.now() - 5000);

  // Empty collection list must succeed
  await assertSucceeds(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("progressLogs")
      .orderBy("createdAt", "desc")
      .limit(100)
      .get()
  );

  // Valid WORKOUT log succeeds
  await assertSucceeds(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("progressLogs")
      .doc("log_1")
      .set(validProgressLogPayload(ALICE_UID, ts))
  );

  // Valid MILESTONE log with weightTenthsKg=0 (omitted) succeeds
  await assertSucceeds(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("progressLogs")
      .doc("log_2")
      .set({
        userId: ALICE_UID,
        category: "MILESTONE",
        title: "کسب کمربند قهوه‌ای",
        durationMinutes: 0,
        readinessScore: 95,
        weightTenthsKg: 0,
        sessionDateIso: "2026-11-19",
        notes: "",
        createdAt: ts,
        updatedAt: ts,
      })
  );

  // Ordered query succeeds
  await assertSucceeds(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("progressLogs")
      .orderBy("createdAt", "desc")
      .limit(100)
      .get()
  );

  // Reject extra @DocumentId id field
  await assertFails(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("progressLogs")
      .doc("log_bad_id")
      .set({
        id: "log_bad_id",
        ...validProgressLogPayload(ALICE_UID, ts),
      })
  );

  // Reject invalid category / readinessScore out of range / bad date
  await assertFails(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("progressLogs")
      .doc("log_bad_cat")
      .set({
        ...validProgressLogPayload(ALICE_UID, ts),
        category: "OTHER",
      })
  );
  await assertFails(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("progressLogs")
      .doc("log_bad_score")
      .set({
        ...validProgressLogPayload(ALICE_UID, ts),
        readinessScore: 105,
      })
  );
  await assertFails(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("progressLogs")
      .doc("log_bad_date")
      .set({
        ...validProgressLogPayload(ALICE_UID, ts),
        sessionDateIso: "2026/11/19",
      })
  );

  // Immutable: update and delete MUST fail
  await assertFails(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("progressLogs")
      .doc("log_1")
      .update({ readinessScore: 99 })
  );
  await assertFails(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("progressLogs")
      .doc("log_1")
      .delete()
  );
});

const MONTH_KEY = "1405-10";

function validPushUpSessionPayload(uid, ts, overrides = {}) {
  return {
    userId: uid,
    monthKey: MONTH_KEY,
    reps: 25,
    rawReps: 26,
    aiVerified: true,
    mode: "CAMERA_AI",
    durationSeconds: 60,
    formScore: 91,
    feedbackFa: "عمق حرکت عالی و کمر صاف بود.",
    duelId: "",
    createdAt: ts,
    updatedAt: ts,
    ...overrides,
  };
}

function validLeaderboardPayload(uid, ts, overrides = {}) {
  return {
    userId: uid,
    displayName: "علی ارسلانی",
    monthKey: MONTH_KEY,
    totalReps: 25,
    bestSetReps: 25,
    sessionsCount: 1,
    aiVerifiedReps: 25,
    aiVerifiedSessions: 1,
    bestFormScore: 91,
    lastMode: "CAMERA_AI",
    createdAt: ts,
    updatedAt: ts,
    ...overrides,
  };
}

function validOpenDuelPayload(creatorId, ts, overrides = {}) {
  return {
    monthKey: MONTH_KEY,
    status: "OPEN",
    targetSeconds: 60,
    creatorId,
    creatorName: "علی",
    creatorReps: 0,
    creatorVerified: false,
    creatorFormScore: 0,
    creatorSubmitted: false,
    opponentId: "",
    opponentName: "",
    opponentReps: 0,
    opponentVerified: false,
    opponentFormScore: 0,
    opponentSubmitted: false,
    winnerId: "",
    memberUids: [creatorId],
    createdAt: ts,
    updatedAt: ts,
    ...overrides,
  };
}

test("Push-up sessions: owner-only, immutable, rejects bad fields and cross-user access", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const ts = new Date(Date.now() - 4000);

  await assertFails(
    unauthDb.collection("users").doc(ALICE_UID).collection("pushupSessions").get()
  );
  await assertSucceeds(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("pushupSessions")
      .orderBy("createdAt", "desc")
      .limit(50)
      .get()
  );
  await assertSucceeds(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("pushupSessions")
      .doc("sess_1")
      .set(validPushUpSessionPayload(ALICE_UID, ts))
  );
  await assertFails(
    bobDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("pushupSessions")
      .doc("sess_1")
      .get()
  );
  await assertFails(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("pushupSessions")
      .doc("sess_1")
      .update({ reps: 99 })
  );
  await assertFails(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("pushupSessions")
      .doc("sess_1")
      .delete()
  );
  await assertFails(
    aliceDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("pushupSessions")
      .doc("sess_bad")
      .set(validPushUpSessionPayload(ALICE_UID, ts, { mode: "CHEAT" }))
  );
});

test("Monthly leaderboard: readable by signed-in users, monotonic owner updates, blocks tampering", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const created = new Date(Date.now() - 8000);
  const later = new Date(Date.now() - 2000);

  const lbPath = () =>
    aliceDb.collection("pushupLeaderboards").doc(MONTH_KEY).collection("entries");

  // Unauthenticated blocked
  await assertFails(
    unauthDb.collection("pushupLeaderboards").doc(MONTH_KEY).collection("entries").get()
  );

  // Alice creates her monthly entry
  await assertSucceeds(lbPath().doc(ALICE_UID).set(validLeaderboardPayload(ALICE_UID, created)));

  // Bob can read leaderboard & query ordered by totalReps
  await assertSucceeds(
    bobDb
      .collection("pushupLeaderboards")
      .doc(MONTH_KEY)
      .collection("entries")
      .orderBy("totalReps", "desc")
      .limit(100)
      .get()
  );

  // Bob cannot overwrite Alice's entry
  await assertFails(
    bobDb
      .collection("pushupLeaderboards")
      .doc(MONTH_KEY)
      .collection("entries")
      .doc(ALICE_UID)
      .update({ totalReps: 999, updatedAt: later })
  );

  // Alice can monotonically increment her score
  await assertSucceeds(
    lbPath().doc(ALICE_UID).update({
      totalReps: 55,
      bestSetReps: 30,
      sessionsCount: 2,
      aiVerifiedReps: 55,
      aiVerifiedSessions: 2,
      bestFormScore: 95,
      lastMode: "CAMERA_AI",
      updatedAt: later,
    })
  );

  // Alice cannot decrement totalReps or delete
  await assertFails(lbPath().doc(ALICE_UID).update({ totalReps: 10, updatedAt: later }));
  await assertFails(lbPath().doc(ALICE_UID).delete());
});

test("1v1 duels: full lifecycle create -> join -> submit both -> completed winner & security checks", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const charlieDb = testEnv.authenticatedContext("charlie_uid_789").firestore();
  const t1 = new Date(Date.now() - 10000);
  const t2 = new Date(Date.now() - 8000);
  const t3 = new Date(Date.now() - 6000);
  const t4 = new Date(Date.now() - 4000);

  const duelRefAlice = aliceDb.collection("pushupDuels").doc("duel_1");
  const duelRefBob = bobDb.collection("pushupDuels").doc("duel_1");

  // Alice creates an OPEN 60s duel
  await assertSucceeds(duelRefAlice.set(validOpenDuelPayload(ALICE_UID, t1)));

  // Open duels query succeeds for Bob
  await assertSucceeds(
    bobDb.collection("pushupDuels").where("status", "==", "OPEN").limit(50).get()
  );

  // Alice cannot join her own duel
  await assertFails(
    duelRefAlice.update({
      status: "ACTIVE",
      opponentId: ALICE_UID,
      opponentName: "علی",
      memberUids: [ALICE_UID, ALICE_UID],
      updatedAt: t2,
    })
  );

  // Bob joins the duel
  await assertSucceeds(
    duelRefBob.update({
      status: "ACTIVE",
      opponentId: BOB_UID,
      opponentName: "بابک",
      memberUids: [ALICE_UID, BOB_UID],
      updatedAt: t2,
    })
  );

  // Member query succeeds for both
  await assertSucceeds(
    bobDb
      .collection("pushupDuels")
      .where("memberUids", "array-contains", BOB_UID)
      .limit(50)
      .get()
  );

  // Non-member Charlie cannot read active duel
  await assertFails(charlieDb.collection("pushupDuels").doc("duel_1").get());

  // Bob cannot submit Alice's reps
  await assertFails(
    duelRefBob.update({
      creatorReps: 1,
      creatorSubmitted: true,
      updatedAt: t3,
    })
  );

  // Alice submits 28 verified reps (Bob not yet submitted -> stays ACTIVE)
  await assertSucceeds(
    duelRefAlice.update({
      creatorReps: 28,
      creatorVerified: true,
      creatorFormScore: 89,
      creatorSubmitted: true,
      updatedAt: t3,
    })
  );

  // Bob tries to cheat winnerId while Alice won -> rejected!
  await assertFails(
    duelRefBob.update({
      opponentReps: 20,
      opponentVerified: false,
      opponentFormScore: 0,
      opponentSubmitted: true,
      status: "COMPLETED",
      winnerId: BOB_UID,
      updatedAt: t4,
    })
  );

  // Bob submits 32 reps -> COMPLETED with Bob as winner
  await assertSucceeds(
    duelRefBob.update({
      opponentReps: 32,
      opponentVerified: true,
      opponentFormScore: 93,
      opponentSubmitted: true,
      status: "COMPLETED",
      winnerId: BOB_UID,
      updatedAt: t4,
    })
  );

  // Duel cannot be deleted or modified after completion
  await assertFails(duelRefAlice.delete());
  await assertFails(
    duelRefAlice.update({ creatorReps: 99, updatedAt: new Date(Date.now() - 1000) })
  );
});

test("1v1 duel: creator can post with initial score and another user can cancel only OPEN own duel", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const t1 = new Date(Date.now() - 6000);
  const t2 = new Date(Date.now() - 2000);

  await assertSucceeds(
    aliceDb
      .collection("pushupDuels")
      .doc("duel_cancel")
      .set(validOpenDuelPayload(ALICE_UID, t1))
  );
  // Bob cannot cancel Alice's duel
  await assertFails(
    bobDb
      .collection("pushupDuels")
      .doc("duel_cancel")
      .update({ status: "CANCELLED", updatedAt: t2 })
  );
  // Alice cancels her OPEN duel
  await assertSucceeds(
    aliceDb
      .collection("pushupDuels")
      .doc("duel_cancel")
      .update({ status: "CANCELLED", updatedAt: t2 })
  );
});


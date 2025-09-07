import * as functions from "firebase-functions";

import * as admin from "firebase-admin";

admin.initializeApp();
const db = admin.firestore();

type CheckPayload = {
  assignmentId: string;
  answers: Array<{ questionId: string; answer: string }>; // строка; для множественного выбора — "A;C"
};

function normalizeText(s: string) {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

function compare(
  type: string,
  user: string,
  correct: any,
  tolerance?: number
): boolean {
  if (type === "number") {
    const u = Number((user || "").toString().replace(",", "."));
    const c = Number(correct);
    if (Number.isNaN(u) || Number.isNaN(c)) return false;
    if (tolerance == null) return u === c;
    return Math.abs(u - c) <= tolerance;
  }

  if (type === "mc") {
    if (Array.isArray(correct)) {
      const uSet = new Set(
        (user || "")
          .split(/[;,]/)
          .map((x) => normalizeText(x))
          .filter(Boolean)
      );
      const cSet = new Set(
        correct.map((x: string) => normalizeText(x)).filter(Boolean)
      );
      if (uSet.size !== cSet.size) return false;
      for (const v of uSet) if (!cSet.has(v)) return false;
      return true;
    }
    return normalizeText(user) === normalizeText(String(correct));
  }

  return normalizeText(user) === normalizeText(String(correct));
}
export const checkAnswers = functions
  .region("us-central1")
  .https.onCall(async (data, context) => {
    const { assignmentId, answers } = data || ({} as CheckPayload);
    if (!assignmentId || !Array.isArray(answers)) {
      throw new functions.https.HttpsError("invalid-argument", "Bad payload");
    }

    const qSnap = await db
      .collection("assignments")
      .doc(assignmentId)
      .collection("questions")
      .get();

    const byId: Record<string, any> = {};
    qSnap.forEach((d) => (byId[d.id] = { id: d.id, ...d.data() }));

    const results = answers.map(({ questionId, answer }) => {
      const q = byId[questionId];
      if (!q) return { questionId, correct: false, reason: "not-found" };
      const ok = compare(
        q.type || "text",
        answer ?? "",
        q.correct,
        q.tolerance
      );
      return { questionId, correct: ok };
    });

    const score = results.filter((r) => r.correct).length;
    return { results, score, total: answers.length };
  });

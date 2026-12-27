import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWorld, fakeSupabase, putObject, seedChild, type FakeWorld } from "./helpers/fakeSupabase";

/**
 * The upload path, end to end, against an in-memory database and bucket.
 *
 * Two promises are being tested and nearly every case is one or the other:
 * a file that was accepted becomes a checked, saved plan; and whatever
 * happens — success, a bad file, the model failing, a crash — the file is
 * not left in storage.
 */

let world: FakeWorld;
const generateSpy = vi.fn();

vi.mock("@/lib/supabaseServer", () => ({
  getServerSupabase: () => fakeSupabase(world),
  getCurrentUser: async () => (world.userId ? { id: world.userId } : null),
  ensureUserRow: async () => {},
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => ({ value: "parent" }), set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    const err = new Error(`NEXT_REDIRECT;${url}`);
    (err as Error & { digest: string }).digest = `NEXT_REDIRECT;replace;${url};307;`;
    throw err;
  },
}));
vi.mock("@/lib/aiService", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/aiService")>();
  return {
    ...real,
    generate: (req: Parameters<typeof real.generate>[0]) => {
      generateSpy(req);
      return override ? override(req) : real.generate(req);
    },
  };
});

let override: ((req: unknown) => Promise<never>) | null = null;

import { NOT_YOURS } from "@/lib/actionErrors";
import { AIServiceError } from "@/lib/aiService";
import {
  analyzeUpload,
  analyzeUploadAction,
  beginUpload,
  beginUploadAction,
} from "@/lib/actions/uploads";
import { HEIC_ADVICE, MAX_IMAGE_BYTES, MAX_UPLOAD_BYTES, STALE_UPLOAD_MS } from "@/lib/uploadRules";

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)]);
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(2000, 1)]);
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic"), Buffer.alloc(200, 1)]);
const TEXT = Buffer.from("Reads grade-level text but hesitates on words with blends.");

const bucket = () => world.buckets["child-uploads"];
const uploads = () => world.tables.uploads;
const sessions = () => world.tables.learning_sessions;

/** begin, then put the bytes where the browser would have. */
async function upload(bytes: Buffer, type: string, childId?: string) {
  const child = childId ?? String(seedChild(world).id);
  const begun = await beginUpload({ childId: child, type, size: bytes.byteLength });
  putObject(world, begun.path, bytes);
  return { ...begun, childId: child };
}

const outcome = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);

beforeEach(() => {
  world = createWorld();
  override = null;
  generateSpy.mockClear();
  delete process.env.ANTHROPIC_API_KEY;
});

describe("starting an upload", () => {
  it("chooses the path itself, inside the person's own folder", async () => {
    const child = seedChild(world);
    const begun = await beginUpload({ childId: String(child.id), type: "application/pdf", size: 5000 });
    expect(begun.path).toMatch(new RegExp(`^${world.userId}/${begun.uploadId}-upload\\.pdf$`));
    expect(begun.token).toBeTruthy();
  });

  it("names the file by its type, never by what it was called on the phone", async () => {
    const child = seedChild(world);
    await beginUpload({ childId: String(child.id), type: "image/jpeg", size: 5000 });
    expect(uploads()).toHaveLength(1);
    expect(uploads()[0]).toMatchObject({
      file_name: "upload.jpg",
      processing_status: "pending",
      // "not known to be gone" until the file is confirmed removed
      deleted_after_processing: false,
    });
  });

  it("refuses a child that is not theirs, and records nothing", async () => {
    const theirs = seedChild(world, { user_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
    const res = await beginUploadAction({ childId: String(theirs.id), type: "image/png", size: 5000 });
    expect(res).toMatchObject({ ok: false });
    expect(uploads()).toHaveLength(0);
  });

  it.each([
    ["a file over the limit", "image/jpeg", MAX_UPLOAD_BYTES + 1, /10 MB/],
    ["an empty file", "image/jpeg", 0, /empty/],
    ["a type we cannot read", "application/zip", 5000, /PNG, JPG, WEBP, PDF and TXT/],
    ["an iPhone HEIC", "image/heic", 5000, /HEIC/],
  ])("refuses %s before anything is stored", async (_label, type, size, message) => {
    const child = seedChild(world);
    const res = await beginUploadAction({ childId: String(child.id), type, size });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(message);
    expect(uploads()).toHaveLength(0);
  });

  it("refuses a signed-out caller", async () => {
    const child = seedChild(world);
    world.signedOut = true;
    const res = await beginUploadAction({ childId: String(child.id), type: "image/png", size: 5000 });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/signed out/i) });
  });

  it("says so plainly when storage has not been set up, and leaves no pending row behind", async () => {
    const child = seedChild(world);
    world.buckets = {};
    const res = await beginUploadAction({ childId: String(child.id), type: "image/png", size: 5000 });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/aren't switched on/) });
    expect(uploads()[0]).toMatchObject({ processing_status: "failed", deleted_after_processing: true });
  });

  it("clears out a file left behind by an upload that never finished", async () => {
    const child = seedChild(world);
    const first = await beginUpload({ childId: String(child.id), type: "image/jpeg", size: JPEG.byteLength });
    putObject(world, first.path, JPEG);
    uploads()[0].created_at = new Date(Date.now() - STALE_UPLOAD_MS - 60_000).toISOString();

    await beginUpload({ childId: String(child.id), type: "image/jpeg", size: JPEG.byteLength });

    expect(bucket().has(first.path)).toBe(false);
    expect(uploads()[0]).toMatchObject({ processing_status: "failed", deleted_after_processing: true });
  });

  it("leaves a file alone while it could still be being read", async () => {
    const child = seedChild(world);
    const first = await beginUpload({ childId: String(child.id), type: "image/jpeg", size: JPEG.byteLength });
    putObject(world, first.path, JPEG);
    await beginUpload({ childId: String(child.id), type: "image/jpeg", size: JPEG.byteLength });
    expect(bucket().has(first.path)).toBe(true);
  });
});

describe("reading an upload", () => {
  it("writes a plan, saves it against the child, and redirects to it", async () => {
    const { uploadId, childId } = await upload(JPEG, "image/jpeg");
    const err = await outcome(analyzeUpload({ uploadId }));
    expect(err?.message).toContain("NEXT_REDIRECT");
    expect(sessions()).toHaveLength(1);
    expect(err?.message).toContain(`/results/${sessions()[0].id}`);
    expect(sessions()[0]).toMatchObject({
      child_id: childId,
      input_type: "upload",
      upload_id: uploadId,
      // The file is gone; its contents are not kept in its place.
      raw_input: null,
    });
  });

  it("removes the file as soon as the plan is written", async () => {
    const { uploadId, path } = await upload(PDF, "application/pdf");
    await outcome(analyzeUpload({ uploadId }));
    expect(bucket().has(path)).toBe(false);
    expect(uploads()[0]).toMatchObject({ processing_status: "done", deleted_after_processing: true });
  });

  it("hands the model the bytes, typed by what they are rather than what they were called", async () => {
    // A JPEG the phone described as a PNG.
    const { uploadId } = await upload(JPEG, "image/png");
    await outcome(analyzeUpload({ uploadId }));
    const req = generateSpy.mock.calls[0][0];
    expect(req.attachment).toMatchObject({ kind: "image", mediaType: "image/jpeg" });
    expect(Buffer.from(req.attachment.data, "base64").equals(JPEG)).toBe(true);
    expect(uploads()[0].file_type).toBe("image/jpeg");
  });

  it("puts a text file in the prompt instead of attaching it", async () => {
    const { uploadId } = await upload(TEXT, "text/plain");
    await outcome(analyzeUpload({ uploadId }));
    const req = generateSpy.mock.calls[0][0];
    expect(req.attachment).toBeUndefined();
    expect(req.user).toContain("hesitates on words with blends");
  });

  it("stores a plan with the server's question ids and one key per question", async () => {
    const { uploadId } = await upload(JPEG, "image/jpeg");
    await outcome(analyzeUpload({ uploadId }));
    const analysis = sessions()[0].analysis_result as {
      practiceWorksheet: { questions: { id: string }[] };
      answerKey: { questionId: string }[];
    };
    const ids = analysis.practiceWorksheet.questions.map((q) => q.id);
    expect(ids).toEqual(ids.map((_, i) => `q${i + 1}`));
    expect(analysis.answerKey.map((k) => k.questionId)).toEqual(ids);
  });

  it("spends an analysis only once a readable file is in hand", async () => {
    const { uploadId } = await upload(HEIC, "image/jpeg");
    await outcome(analyzeUpload({ uploadId }));
    expect(world.writes).not.toContain("rpc consume_ai_quota");
    expect(generateSpy).not.toHaveBeenCalled();
  });
});

describe("a file we cannot use is refused, and removed", () => {
  const refused = async (bytes: Buffer, type: string) => {
    const { uploadId, path } = await upload(bytes, type);
    const res = await analyzeUploadAction({ uploadId });
    expect(bucket().has(path), "the file was left in storage").toBe(false);
    expect(uploads()[0]).toMatchObject({ processing_status: "failed", deleted_after_processing: true });
    expect(sessions()).toHaveLength(0);
    return res;
  };

  it("an iPhone HEIC that arrived calling itself a JPEG gets the HEIC advice", async () => {
    expect(await refused(HEIC, "image/jpeg")).toEqual({ ok: false, error: HEIC_ADVICE });
  });

  it("bytes that are not what they claim", async () => {
    const res = await refused(Buffer.alloc(4000, 7), "application/pdf");
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/couldn't read that file/) });
  });

  it("a binary file declared as text", async () => {
    const res = await refused(Buffer.concat([Buffer.from("hello"), Buffer.alloc(50, 0)]), "text/plain");
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/couldn't read that file/) });
  });

  it("a photo too large for the model to take", async () => {
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(MAX_IMAGE_BYTES, 1)]);
    const res = await refused(big, "image/jpeg");
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/under 7 MB/) });
  });

  it("an upload that never arrived", async () => {
    const child = seedChild(world);
    const begun = await beginUpload({ childId: String(child.id), type: "image/jpeg", size: 5000 });
    const res = await analyzeUploadAction({ uploadId: begun.uploadId });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/didn't finish uploading/) });
    expect(uploads()[0].processing_status).toBe("failed");
  });
});

describe("when something goes wrong after the file is accepted", () => {
  it("the model failing still removes the file, and says what happened", async () => {
    override = async () => {
      throw new AIServiceError("busy", "RateLimitError", "report-card@test");
    };
    const { uploadId, path } = await upload(JPEG, "image/jpeg");
    const res = await analyzeUploadAction({ uploadId });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/full right now/) });
    expect(bucket().has(path)).toBe(false);
    expect(uploads()[0]).toMatchObject({ processing_status: "failed", deleted_after_processing: true });
    expect(sessions()).toHaveLength(0);
  });

  it("failing to save the plan still removes the file", async () => {
    const { uploadId, path } = await upload(JPEG, "image/jpeg");
    world.fail["learning_sessions.insert"] = { code: "23514", message: "check violation" };
    const res = await analyzeUploadAction({ uploadId });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/couldn't save it/) });
    expect(bucket().has(path)).toBe(false);
  });

  it("if storage will not let the file go, the row keeps saying so and the next visit removes it", async () => {
    const { uploadId, path, childId } = await upload(JPEG, "image/jpeg");
    world.fail["storage.remove"] = { code: "500", message: "storage unavailable" };
    await outcome(analyzeUpload({ uploadId }));
    expect(bucket().has(path)).toBe(true);
    expect(uploads()[0]).toMatchObject({ processing_status: "done", deleted_after_processing: false });

    // Later, storage is back and the same person starts another upload.
    world.fail["storage.remove"] = undefined;
    uploads()[0].created_at = new Date(Date.now() - STALE_UPLOAD_MS - 60_000).toISOString();
    await beginUpload({ childId, type: "image/jpeg", size: 5000 });
    expect(bucket().has(path)).toBe(false);
    expect(uploads()[0]).toMatchObject({ processing_status: "done", deleted_after_processing: true });
  });

  it("a daily limit already spent removes the file too", async () => {
    world.rpc.consume_ai_quota = () => ({ data: [{ allowed: false, used: 20 }], error: null });
    const { uploadId, path } = await upload(JPEG, "image/jpeg");
    const res = await analyzeUploadAction({ uploadId });
    expect(res.ok).toBe(false);
    expect(bucket().has(path)).toBe(false);
    expect(generateSpy).not.toHaveBeenCalled();
  });
});

describe("who may read what", () => {
  it("one tap is one analysis: a second request for the same upload is refused", async () => {
    const { uploadId } = await upload(JPEG, "image/jpeg");
    await outcome(analyzeUpload({ uploadId }));
    const again = await analyzeUploadAction({ uploadId });
    expect(again).toMatchObject({ ok: false, error: expect.stringMatching(/already being read/) });
    expect(sessions()).toHaveLength(1);
    expect(generateSpy).toHaveBeenCalledTimes(1);
  });

  it("someone else's upload cannot be found, let alone read", async () => {
    const { uploadId, path } = await upload(JPEG, "image/jpeg");
    world.userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const res = await analyzeUploadAction({ uploadId });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/couldn't find that/) });
    expect(bucket().has(path), "another person's request removed the file").toBe(true);
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it("a row pointing outside the person's own folder is refused before storage is asked", async () => {
    const { uploadId } = await upload(JPEG, "image/jpeg");
    uploads()[0].storage_path = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/11111111-1111-4111-8111-111111111111-upload.jpg";
    const res = await analyzeUploadAction({ uploadId });
    expect(res).toEqual({ ok: false, error: NOT_YOURS });
    // Refused before the claim, so before any call to storage.
    expect(uploads()[0].processing_status).toBe("pending");
    expect(world.writes.filter((w) => w.startsWith("storage."))).toEqual([]);
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it("an id that is not an id never reaches the database", async () => {
    const res = await analyzeUploadAction({ uploadId: "../../etc/passwd" });
    expect(res.ok).toBe(false);
    expect(world.writes).toEqual([]);
  });
});

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PluginAttachmentSearchPayloadSchema } from "@getpaseo/plugin";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createAnnotationHandlers,
  createArchiveCleanupHandler,
} from "../server/handlers";
import { AnnotationStore } from "../server/store";
import {
  ANNOTATION_RESOURCE_TYPE,
  ANNOTATION_STORE_VERSION,
  MAX_ANNOTATIONS_PER_AGENT,
} from "../shared/types";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "paseo-ann-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe("server/store AnnotationStore", () => {
  it("initializes empty when annotations.json does not exist", async () => {
    const dir = await makeTempDir();
    const store = new AnnotationStore(dir);
    await store.load();

    expect(await store.list()).toEqual([]);
    expect(await store.list("agent-1")).toEqual([]);
  });

  it("supports full CRUD, prunes empty agent keys, and persists across reopen", async () => {
    const dir = await makeTempDir();
    const store = new AnnotationStore(dir);

    const added1 = await store.add({
      agentId: "agent-1",
      workspaceId: "ws-1",
      messageId: "msg-1",
      role: "assistant",
      quote: "First quote",
      comment: "Initial note",
    });
    const added2 = await store.add({
      agentId: "agent-1",
      workspaceId: "ws-1",
      role: "user",
      quote: "Second quote",
      comment: "",
    });
    const addedOther = await store.add({
      agentId: "agent-2",
      workspaceId: "ws-2",
      role: "assistant",
      quote: "Other agent quote",
      comment: "Keep me",
    });

    expect(added1.annotations).toHaveLength(1);
    expect(added2.annotations).toHaveLength(2);
    expect(await store.list("agent-1")).toHaveLength(2);
    expect(await store.list()).toHaveLength(3);

    const updated = await store.update({
      agentId: "agent-1",
      id: added1.annotation.id,
      comment: "Updated note",
    });
    expect(updated.annotation.comment).toBe("Updated note");
    expect(updated.annotation.updatedAt).toBeGreaterThanOrEqual(
      added1.annotation.createdAt,
    );

    // Reopen fresh instance from disk
    const reopened = new AnnotationStore(dir);
    await reopened.load();
    const reopenedAgent1 = await reopened.list("agent-1");
    expect(reopenedAgent1).toHaveLength(2);
    expect(reopenedAgent1[0]?.comment).toBe("Updated note");

    // Remove one item
    const afterRemoveOne = await reopened.remove({
      agentId: "agent-1",
      ids: [added1.annotation.id],
    });
    expect(afterRemoveOne.annotations.map((a) => a.id)).toEqual([
      added2.annotation.id,
    ]);

    // Remove last item -> prunes agent-1 key on disk
    const afterRemoveAll = await reopened.remove({
      agentId: "agent-1",
      ids: [added2.annotation.id],
    });
    expect(afterRemoveAll.annotations).toEqual([]);

    const raw = JSON.parse(
      await fs.readFile(path.join(dir, "annotations.json"), "utf8"),
    ) as { version: number; byAgent: Record<string, unknown[]> };
    expect(raw.version).toBe(ANNOTATION_STORE_VERSION);
    expect(Object.hasOwn(raw.byAgent, "agent-1")).toBe(false);
    expect(raw.byAgent["agent-2"]).toHaveLength(1);

    // Clear unknown agent is a clean no-op
    expect(await reopened.clear("agent-missing")).toEqual({ annotations: [] });

    // Clear remaining agent prunes key
    await reopened.clear(addedOther.annotation.agentId);
    const rawAfterClear = JSON.parse(
      await fs.readFile(path.join(dir, "annotations.json"), "utf8"),
    ) as { byAgent: Record<string, unknown[]> };
    expect(rawAfterClear.byAgent).toEqual({});
  });

  it("serializes concurrent writes atomically with no lost updates or leftover tmp files", async () => {
    const dir = await makeTempDir();
    const store = new AnnotationStore(dir);

    const count = 20;
    await Promise.all(
      Array.from({ length: count }, (_, idx) =>
        store.add({
          agentId: "agent-concurrent",
          workspaceId: "ws-1",
          role: "assistant",
          quote: `Quote ${idx}`,
          comment: `Comment ${idx}`,
        }),
      ),
    );

    const items = await store.list("agent-concurrent");
    expect(items).toHaveLength(count);
    expect(new Set(items.map((item) => item.quote)).size).toBe(count);

    const files = await fs.readdir(dir);
    expect(files).toEqual(["annotations.json"]);

    const reopened = new AnnotationStore(dir);
    expect(await reopened.list("agent-concurrent")).toHaveLength(count);
  });

  it("keeps the write queue usable after a rejected mutation", async () => {
    const dir = await makeTempDir();
    const store = new AnnotationStore(dir);

    await expect(
      store.update({
        agentId: "agent-1",
        id: "does-not-exist",
        comment: "nope",
      }),
    ).rejects.toThrow(/not found/i);

    const added = await store.add({
      agentId: "agent-1",
      workspaceId: "ws-1",
      role: "unknown",
      quote: "Still works",
      comment: "",
    });
    expect(added.annotations).toHaveLength(1);
  });

  it("backs up corrupt JSON and recovers cleanly to an empty store", async () => {
    const dir = await makeTempDir();
    const corruptContent = "{ not valid json !!!";
    await fs.writeFile(path.join(dir, "annotations.json"), corruptContent, "utf8");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const store = new AnnotationStore(dir);
    await store.load();

    expect(await store.list()).toEqual([]);
    expect(warnSpy).toHaveBeenCalled();

    const files = await fs.readdir(dir);
    const backup = files.find((name) =>
      /^annotations\.corrupt\.\d+\.json$/.test(name),
    );
    expect(backup).toBeDefined();
    expect(await fs.readFile(path.join(dir, backup!), "utf8")).toBe(
      corruptContent,
    );

    // Subsequent writes succeed cleanly
    await store.add({
      agentId: "agent-1",
      workspaceId: "ws-1",
      role: "assistant",
      quote: "Recovered",
      comment: "",
    });
    expect(await store.list("agent-1")).toHaveLength(1);
  });

  it("backs up schema-invalid store file and recovers cleanly", async () => {
    const dir = await makeTempDir();
    const badSchema = JSON.stringify({ version: 99, byAgent: {} });
    await fs.writeFile(path.join(dir, "annotations.json"), badSchema, "utf8");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const store = new AnnotationStore(dir);
    await store.load();

    expect(await store.list()).toEqual([]);
    expect(warnSpy).toHaveBeenCalled();

    const files = await fs.readdir(dir);
    const backup = files.find((name) =>
      /^annotations\.corrupt\.\d+\.json$/.test(name),
    );
    expect(backup).toBeDefined();
    expect(await fs.readFile(path.join(dir, backup!), "utf8")).toBe(badSchema);
  });

  it("enforces MAX_ANNOTATIONS_PER_AGENT (50) and allows new writes after removal", async () => {
    const dir = await makeTempDir();
    const store = new AnnotationStore(dir);

    for (let i = 0; i < MAX_ANNOTATIONS_PER_AGENT; i += 1) {
      await store.add({
        agentId: "agent-cap",
        workspaceId: "ws-1",
        role: "assistant",
        quote: `Line ${i}`,
        comment: "",
      });
    }

    await expect(
      store.add({
        agentId: "agent-cap",
        workspaceId: "ws-1",
        role: "assistant",
        quote: "One too many",
        comment: "",
      }),
    ).rejects.toThrow(/max 50/i);

    const list = await store.list("agent-cap");
    expect(list).toHaveLength(MAX_ANNOTATIONS_PER_AGENT);

    await store.remove({
      agentId: "agent-cap",
      ids: [list[0]!.id],
    });
    await store.add({
      agentId: "agent-cap",
      workspaceId: "ws-1",
      role: "assistant",
      quote: "Fits now",
      comment: "",
    });
    expect(await store.list("agent-cap")).toHaveLength(MAX_ANNOTATIONS_PER_AGENT);
  });

  it("rejects duplicate annotation ids for the same agent", async () => {
    const dir = await makeTempDir();
    const store = new AnnotationStore(dir);

    await store.add({
      id: "fixed-id",
      agentId: "agent-1",
      workspaceId: "ws-1",
      role: "assistant",
      quote: "First",
      comment: "",
    });

    await expect(
      store.add({
        id: "fixed-id",
        agentId: "agent-1",
        workspaceId: "ws-1",
        role: "assistant",
        quote: "Duplicate",
        comment: "",
      }),
    ).rejects.toThrow(/already exists/i);
  });

  it("searches case-insensitively across quote, comment, and agentId", async () => {
    const dir = await makeTempDir();
    const store = new AnnotationStore(dir);

    await store.add({
      agentId: "alpha-agent",
      workspaceId: "ws-1",
      role: "assistant",
      quote: "Atomic rename guarantees safety",
      comment: "Check Windows behavior",
    });
    await store.add({
      agentId: "beta-agent",
      workspaceId: "ws-1",
      role: "user",
      quote: "中文引用内容",
      comment: "需要兼容输入法",
    });

    expect(await store.search("")).toHaveLength(2);
    expect(await store.search("ATOMIC")).toHaveLength(1);
    expect(await store.search("windows")).toHaveLength(1);
    expect(await store.search("BETA-")).toHaveLength(1);
    expect(await store.search("中文")).toHaveLength(1);
    expect(await store.search("no-match-xyz")).toEqual([]);
  });

  it("recovers load() after a transient read failure instead of poisoning loadPromise", async () => {
    const dir = await makeTempDir();
    const store = new AnnotationStore(dir);

    const readErr = Object.assign(new Error("transient eacces"), {
      code: "EACCES",
    });
    vi.spyOn(fs, "readFile").mockRejectedValueOnce(readErr);

    await expect(store.load()).rejects.toThrow("transient eacces");

    // Next load should retry cleanly rather than returning the stale rejected promise
    await expect(store.load()).resolves.toBeUndefined();
    expect(await store.list()).toEqual([]);
  });

  it("retries atomic rename on transient Windows EPERM/EBUSY errors", async () => {
    const dir = await makeTempDir();
    const store = new AnnotationStore(dir);
    const realRename = fs.rename.bind(fs);

    let failedOnce = false;
    vi.spyOn(fs, "rename").mockImplementation(async (oldPath, newPath) => {
      if (!failedOnce) {
        failedOnce = true;
        throw Object.assign(new Error("file locked"), { code: "EPERM" });
      }
      return realRename(oldPath, newPath);
    });

    const added = await store.add({
      agentId: "agent-win",
      workspaceId: "ws-1",
      role: "assistant",
      quote: "Windows atomic rename",
      comment: "",
    });
    expect(added.annotations).toHaveLength(1);
    expect(failedOnce).toBe(true);
    expect(await fs.readdir(dir)).toEqual(["annotations.json"]);
  });
});

describe("server/handlers", () => {
  it("serves hostInfo and attachment-formatted search payloads", async () => {
    const dir = await makeTempDir();
    const store = new AnnotationStore(dir);
    const handlers = createAnnotationHandlers(store, {
      id: "host-mac-mini",
      label: "Mac mini",
    });

    expect(await handlers.hostInfo({})).toEqual({
      hostId: "host-mac-mini",
      hostLabel: "Mac mini",
    });

    const added = await handlers.add({
      agentId: "agent-42",
      workspaceId: "ws-1",
      role: "assistant",
      quote: "Preserve fenced code blocks",
      comment: "Great detail",
    });

    const searchPayload = await handlers.search({ query: "fenced" });
    const parsed = PluginAttachmentSearchPayloadSchema.parse(searchPayload);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({
      id: added.annotation.id,
      identifier: "#1",
      title: "Great detail",
      subtitle: "Preserve fenced code blocks",
      url: "paseo://h/host-mac-mini/agent/agent-42",
      resourceType: ANNOTATION_RESOURCE_TYPE,
    });

    expect((await handlers.list({ agentId: "agent-42" })).annotations).toHaveLength(1);
    expect(
      (
        await handlers.update({
          agentId: "agent-42",
          id: added.annotation.id,
          comment: "Revised",
        })
      ).annotation.comment,
    ).toBe("Revised");
    expect(
      (
        await handlers.remove({
          agentId: "agent-42",
          ids: [added.annotation.id],
        })
      ).annotations,
    ).toEqual([]);
    expect((await handlers.clear({ agentId: "agent-42" })).annotations).toEqual(
      [],
    );
  });

  it("clears archived agent annotations without throwing on store errors", async () => {
    const dir = await makeTempDir();
    const store = new AnnotationStore(dir);
    const onArchive = createArchiveCleanupHandler(store);

    await store.add({
      agentId: "agent-archive-me",
      workspaceId: "ws-1",
      role: "assistant",
      quote: "Will be cleared",
      comment: "",
    });
    await store.add({
      agentId: "agent-keep-me",
      workspaceId: "ws-1",
      role: "assistant",
      quote: "Should remain",
      comment: "",
    });

    await onArchive({
      agent: {
        id: "agent-archive-me",
        workspaceId: "ws-1",
        parentAgentId: null,
        provider: "claude",
        cwd: "/tmp",
        title: null,
        background: false,
        metadata: {},
      },
      archivedAt: new Date().toISOString(),
    });

    expect(await store.list("agent-archive-me")).toEqual([]);
    expect(await store.list("agent-keep-me")).toHaveLength(1);

    // Must swallow errors cleanly so archive hook never rejects
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(store, "clear").mockRejectedValueOnce(new Error("disk error"));

    await expect(
      onArchive({
        agent: {
          id: "agent-keep-me",
          workspaceId: "ws-1",
          parentAgentId: null,
          provider: "claude",
          cwd: "/tmp",
          title: null,
          background: false,
          metadata: {},
        },
        archivedAt: new Date().toISOString(),
      }),
    ).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});

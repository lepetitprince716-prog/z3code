import { describe, expect, it, vi } from "vite-plus/test";
import { EnvironmentId, ThreadId, type ScopedThreadRef } from "@t3tools/contracts";
import { mFallback } from "gt-i18n";
import type { Nodes } from "mdast";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type { M } from "gt-i18n";

import {
  formatThreadLink,
  guessThreadLinkRef,
  threadPageLink,
  parseThreadLinkHref,
  replaceThreadLinks,
  threadLinkCandidates,
  threadLinkLabelText,
  threadLinkRefs,
} from "./threadLinks.ts";
import { relabelThreadLinks } from "./threadLinksCopy.ts";

const ref = (environmentId: string, threadId = "chat-1") => ({
  environmentId: EnvironmentId.make(environmentId),
  threadId: ThreadId.make(threadId),
});
const v1 = (threadId: string) => ({ environmentId: null, threadId: ThreadId.make(threadId) });
const local = EnvironmentId.make("local");
const titlesIn =
  (titles: Record<string, Record<string, string>>) =>
  ({ environmentId, threadId }: ScopedThreadRef) =>
    titles[environmentId]?.[threadId];
const japanese: M = (encodedMsg, options) => {
  const english = mFallback(encodedMsg, options);
  return (
    english === "Thread no longer available" ? "スレッドは利用できなくなりました" : english
  ) as typeof english;
};

describe("thread link destinations", () => {
  it("names a v1 link's thread in the message's environment, as written and then decoded", () => {
    expect(threadLinkCandidates(v1("provider%3A1"), local)).toEqual([
      ref("local", "provider%3A1"),
      ref("local", "provider:1"),
    ]);
  });

  it("opens a v2 link only in its own environment", () => {
    const there = ref("there", "a%3A1");
    expect(threadLinkCandidates(there, local)).toEqual([there, ref("there", "a:1")]);
    expect(guessThreadLinkRef(there, [ref("elsewhere", "a%3A1"), ref("elsewhere", "a:1")])).toBe(
      null,
    );
  });
});

describe("thread links", () => {
  it("reads links in saved messages and writes the current scheme when relabeling", () => {
    expect(parseThreadLinkHref("t3-thread://v1/old")).toEqual(v1("old"));
    expect(relabelThreadLinks("<t3-thread://v2/there/t1>", local, () => "Notes")).toBe(
      "[Notes](z3code-thread://v2/there/t1)",
    );
  });

  it("takes the ids verbatim, percent escapes included", () => {
    expect(parseThreadLinkHref("z3code-thread://v1/mcp:1234")).toEqual(v1("mcp:1234"));
    expect(parseThreadLinkHref("z3code-thread://v1/thread:delegated-task:mcp%3A1")).toEqual(
      v1("thread:delegated-task:mcp%3A1"),
    );
    expect(parseThreadLinkHref("z3code-thread://v2/env-1/thread:a/b%3A1")).toEqual(
      ref("env-1", "thread:a/b%3A1"),
    );
  });

  it("rejects other links and an empty id", () => {
    expect(parseThreadLinkHref("https://example.com")).toBeNull();
    expect(parseThreadLinkHref("z3code-thread://v1/")).toBeNull();
    expect(parseThreadLinkHref("z3code-thread://v1/ ")).toBeNull();
    expect(parseThreadLinkHref("z3code-thread://v2/env-1")).toBeNull();
    expect(parseThreadLinkHref("z3code-thread://v2/env-1/")).toBeNull();
    expect(parseThreadLinkHref("z3code-thread://v2//chat-1")).toBeNull();
  });

  it("titles a v2 link from its own environment and writes it with that title", () => {
    const title = titlesIn({ local: { t1: "Here" }, there: { t1: "There" } });
    expect(
      relabelThreadLinks(
        "<z3code-thread://v2/there/t1> and [old](z3code-thread://v2/local/t1)",
        local,
        title,
      ),
    ).toBe("[There](z3code-thread://v2/there/t1) and [Here](z3code-thread://v2/local/t1)");
  });

  it("turns a v2 link it cannot resolve into plain text, never the raw link", () => {
    expect(
      relabelThreadLinks(
        "<z3code-thread://v2/there/t1>, <z3code-thread://v2/local/t1>, [Old title](z3code-thread://v2/there/t1)",
        local,
        () => undefined,
      ),
    ).toBe("Thread on another workstation, Thread no longer available, Old title");
    expect(relabelThreadLinks("[Old](z3code-thread://v1/t1)", local, () => undefined)).toBe(
      "[Old](z3code-thread://v1/t1)",
    );
    expect(
      relabelThreadLinks("See <z3code-thread://v1/gone>", local, () => undefined, japanese),
    ).toBe("See スレッドは利用できなくなりました");
  });

  it("shows a title with square brackets as written", () => {
    const relabeled = relabelThreadLinks(
      "See <z3code-thread://v2/local/t1>",
      local,
      () => "[Project] Set up API key",
    );
    const text = (node: Nodes): string =>
      "value" in node ? node.value : "children" in node ? node.children.map(text).join("") : "";
    const links: string[] = [];
    const visit = (node: Nodes) => {
      if (node.type === "link") links.push(text(node));
      else if ("children" in node) node.children.forEach(visit);
    };
    visit(unified().use(remarkParse).parse(relabeled));
    expect(links).toEqual(["[Project] Set up API key"]);
  });

  it("leaves links inside code spans and fences as written", () => {
    const markdown = [
      "Live [old](z3code-thread://v1/t1), literal `[old](z3code-thread://v1/t1)`.",
      "```md",
      "<z3code-thread://v2/local/t1>",
      "```",
      "After <z3code-thread://v2/local/t1>",
    ].join("\n");
    expect(relabelThreadLinks(markdown, local, () => "New")).toBe(
      [
        "Live [New](z3code-thread://v1/t1), literal `[old](z3code-thread://v1/t1)`.",
        "```md",
        "<z3code-thread://v2/local/t1>",
        "```",
        "After [New](z3code-thread://v2/local/t1)",
      ].join("\n"),
    );
    const nested = [
      "> > ```md",
      ">> <z3code-thread://v2/local/t1>",
      ">>```",
      "> > <z3code-thread://v2/local/t1>",
    ];
    expect(relabelThreadLinks(nested.join("\n"), local, () => "New")).toBe(
      [...nested.slice(0, 3), "> > [New](z3code-thread://v2/local/t1)"].join("\n"),
    );
    const deepNested = "> > > > > ```\n> > > > > <z3code-thread://v2/local/t1> ```";
    expect(relabelThreadLinks(deepNested, local, () => "New")).toBe(deepNested);
    const labels: Array<string | undefined> = [];
    const separated = "[Label\u2028> > example](z3code-thread://v1/t1)";
    expect(replaceThreadLinks(separated, (_link, label) => void labels.push(label))).toBe(
      separated,
    );
    expect(labels).toEqual(["Label\u2028> > example"]);
    for (const escaped of [
      "\\``<z3code-thread://v2/env-1/t1>`",
      "\\```<z3code-thread://v2/env-1/t1>``",
    ]) {
      expect(threadLinkRefs(escaped, local)).toEqual([]);
    }
    const indented = "    <z3code-thread://v2/local/demo>\n\nSee <z3code-thread://v2/local/prose>";
    expect(threadLinkRefs(indented, local)).toEqual([ref("local", "prose")]);
    expect(relabelThreadLinks(indented, local, () => "New")).toBe(
      "    <z3code-thread://v2/local/demo>\n\nSee [New](z3code-thread://v2/local/prose)",
    );
    expect(relabelThreadLinks("\t<z3code-thread://v2/local/demo>", local, () => "New")).toBe(
      "\t<z3code-thread://v2/local/demo>",
    );
    expect(relabelThreadLinks(">     <z3code-thread://v2/local/demo>", local, () => "New")).toBe(
      ">     <z3code-thread://v2/local/demo>",
    );
    expect(
      relabelThreadLinks("Intro\n    <z3code-thread://v2/local/prose>", local, () => "New"),
    ).toBe("Intro\n    [New](z3code-thread://v2/local/prose)");
    // Code spans and autolinks bind tighter than link brackets.
    for (const literal of [
      "See [label `](z3code-thread://v2/local/t1)`",
      "[see <https://example.com/a](z3code-thread://v2/local/t1)>",
    ]) {
      expect(relabelThreadLinks(literal, local, () => "New")).toBe(literal);
    }
    expect(
      relabelThreadLinks(
        "Note [x `a](b)` see <z3code-thread://v2/local/t1> in `src/app.ts`",
        local,
        () => "New",
      ),
    ).toBe("Note [x `a](b)` see [New](z3code-thread://v2/local/t1) in `src/app.ts`");
  });

  it("lists the threads a message's links can name, outside code", () => {
    expect(
      threadLinkRefs(
        "<z3code-thread://v2/there/t1> [a](z3code-thread://v1/t%3A2) `<z3code-thread://v2/code/t3>`",
        local,
      ),
    ).toEqual([ref("there", "t1"), ref("local", "t%3A2"), ref("local", "t:2")]);
  });

  it("lists a message's thread links on runtimes whose matchAll omits named groups, such as Hermes", () => {
    const matchAll = String.prototype.matchAll;
    using _hermes = vi.spyOn(String.prototype, "matchAll").mockImplementation(function (
      this: string,
      regexp: RegExp,
    ) {
      return matchAll.call(this, regexp).map((match) => {
        delete match.groups;
        return match;
      });
    });
    expect(
      threadLinkRefs("<z3code-thread://v2/local/t1> [a](z3code-thread://v2/there/t2)", local),
    ).toEqual([ref("local", "t1"), ref("there", "t2")]);
  });

  it("keeps a title's backslashes and markup characters as written", () => {
    const title = String.raw`C:\*draft [x] snake\_case *em* C:\draft*notes*&copy;[x]`;
    const link = String.raw`[C:&#92;&#42;draft \[x\] snake\\\_case \*em\* C:&#92;draft&#42;notes&#42;&#38;copy;&#91;x&#93;](z3code-thread://v2/there/t1)`;
    expect(formatThreadLink(ref("there", "t1"), title)).toBe(link);
    expect(threadLinkLabelText(link.slice(1, link.indexOf("](")))).toBe(title);
    expect(threadLinkRefs(link, local)).toEqual([ref("there", "t1")]);
    expect(relabelThreadLinks("<z3code-thread://v2/there/t1>", local, () => title)).toBe(link);
    expect(relabelThreadLinks(link, local, () => title)).toBe(link);
  });

  it("keeps a link whose title ends a drive path with a backslash", () => {
    for (const title of ["C:\\draft\\", "C:\\", "C:\\*draft\\"]) {
      const link = relabelThreadLinks("<z3code-thread://v2/there/t1>", local, () => title);
      expect(threadLinkRefs(link, local)).toEqual([ref("there", "t1")]);
      expect(threadLinkLabelText(link.slice(1, link.lastIndexOf("](")))).toBe(title);
    }
  });

  it("escapes a written label once when it stands in for the title", () => {
    const written = String.raw`[\*draft\* \[Data\] back\\slash](z3code-thread://v2/there/t1)`;
    expect(relabelThreadLinks(written, local, (_ref, label) => label)).toBe(written);
    expect(relabelThreadLinks(written, local, () => "")).toBe(written);
  });

  it("reads a written label as the text it shows when it stands in for the title", () => {
    const title = (_ref: ScopedThreadRef, label: string | undefined) => label;
    expect(
      relabelThreadLinks("[R&amp;D *notes* `v2`](z3code-thread://v2/there/t1)", local, title),
    ).toBe("[R\\&D notes v2](z3code-thread://v2/there/t1)");
    expect(relabelThreadLinks("[# Plan](z3code-thread://v2/there/t1)", local, title)).toBe(
      "[# Plan](z3code-thread://v2/there/t1)",
    );
    expect(relabelThreadLinks("[first\\\nsecond](z3code-thread://v2/there/t1)", local, title)).toBe(
      "[first second](z3code-thread://v2/there/t1)",
    );
    expect(
      relabelThreadLinks("[![Logo](logo.png)](z3code-thread://v2/there/t1)", local, title),
    ).toBe("[Logo](z3code-thread://v2/there/t1)");
  });

  it("writes a titleless autolink that opens that exact thread", () => {
    const link = formatThreadLink(ref("env-1", "thread:delegated-task:mcp%3A1"));
    expect(link).toBe("<z3code-thread://v2/env-1/thread:delegated-task:mcp%3A1>");
    expect(parseThreadLinkHref(link.slice(1, -1))).toEqual(
      ref("env-1", "thread:delegated-task:mcp%3A1"),
    );
  });
});

describe("thread page links", () => {
  it("writes an HTTP link at the supplied origin without changing either id", () => {
    const thread = ref("env.1", "thread:delegated/mcp%3A1.");
    expect(threadPageLink(thread, "https://workstation.example.test")).toBe(
      "https://workstation.example.test/threads/env%2E1/thread%3Adelegated%2Fmcp%253A1%2E",
    );
  });

  it("treats old hosted thread URLs as ordinary links", () => {
    const href = "https://app.example.com/threads/env-1/thread-1";
    expect(parseThreadLinkHref(href)).toBeNull();
    expect(threadLinkRefs(`[Thread](${href})`, local)).toEqual([]);
  });

  it("writes a v1 link when a slash prevents using the environment id", () => {
    const thread = ref("env/test", "thread-1");
    const markdown = formatThreadLink(thread);
    expect(markdown).toBe("<z3code-thread://v1/thread-1>");
    expect(parseThreadLinkHref(markdown.slice(1, -1))).toEqual(v1(thread.threadId));
  });
});

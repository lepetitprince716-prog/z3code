import { describe, expect, it } from "vite-plus/test";

import { withoutRemoteUrlCredentials } from "./cloneUrl.ts";

describe("withoutRemoteUrlCredentials", () => {
  it.each([
    ["https://user:pa@ss@git.example.com/repo.git?token=1", "https://git.example.com/repo.git"],
    ["ssh://git@git.example.com/repo.git", "ssh://git@git.example.com/repo.git"],
    ["ssh://git:pa@ss@git.example.com:2222/repo.git", "ssh://git@git.example.com:2222/repo.git"],
    ["git+ssh://git:secret@git.example.com/repo.git", "git+ssh://git@git.example.com/repo.git"],
    ["ssh+git://git:secret@git.example.com/repo.git", "ssh+git://git@git.example.com/repo.git"],
    ["notssh://token@git.example.com/repo.git", "notssh://git.example.com/repo.git"],
    ["sshx://token@git.example.com/repo.git", "sshx://git.example.com/repo.git"],
    ["ftp://user:secret@git.example.com/repo.git", "ftp://git.example.com/repo.git"],
    ["ftps://user:secret@git.example.com/repo.git", "ftps://git.example.com/repo.git"],
    ["git://git.example.com/repo.git", "git://git.example.com/repo.git"],
    ["ftp://git.example.com/repo.git?token=1", "ftp://git.example.com/repo.git"],
    [
      "ssh://git:secret@git.example.com/repo.git?token=1",
      "ssh://git@git.example.com/repo.git?token=1",
    ],
    ["ftp://user:pa#ss@git.example.com/repo.git", "ftp://git.example.com/repo.git"],
    ["ftp://user:pa?ss@git.example.com/repo.git", "ftp://git.example.com/repo.git"],
    ["https://user:pa#ss@git.example.com/repo.git", "https://git.example.com/repo.git"],
    ["ssh://git:pa#ss@git.example.com/repo.git", "ssh://git@git.example.com/repo.git"],
    ["ssh://git:pa?ss@git.example.com/repo.git", "ssh://git@git.example.com/repo.git"],
    ["ssh://git@git.example.com/repo.git?x=1", "ssh://git@git.example.com/repo.git?x=1"],
    ["  https://user:secret@git.example.com/repo.git", "https://git.example.com/repo.git"],
    ["git@git.example.com:team/repo.git", "git@git.example.com:team/repo.git"],
    [
      "helper::https://user:secret@git.example.com/repo.git",
      "helper::https://git.example.com/repo.git",
    ],
    [
      "helper::ftp://user:secret@git.example.com/repo.git",
      "helper::ftp://git.example.com/repo.git",
    ],
  ])("cleans %s", (remote, expected) => {
    expect(withoutRemoteUrlCredentials(remote)).toBe(expected);
  });
});

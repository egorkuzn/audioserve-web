import { orderFiles, encodePathParameter } from ".";

describe("audio path encoding", () => {
  test("encodes only parameter", () => {
    const res = encodePathParameter("/0/audio/test?#");
    expect(res).toEqual("/0/audio/test%3F%23");
  });
});

describe("orderFiles", () => {
  const f = (path: string) => ({ path });
  it("сортирует по порядку с сервера, неизвестные — в конце", () => {
    const files = [f("A/b.mp3"), f("A/manual.mp3"), f("A/a.mp3"), f("A/c.mp3")];
    expect(orderFiles(files, ["A/c.mp3", "A/a.mp3", "A/b.mp3"]).map((x) => x.path)).toEqual([
      "A/c.mp3",
      "A/a.mp3",
      "A/b.mp3",
      "A/manual.mp3",
    ]);
  });
  it("без порядка оставляет как есть", () => {
    const files = [f("x"), f("y")];
    expect(orderFiles(files, [])).toBe(files);
  });
});

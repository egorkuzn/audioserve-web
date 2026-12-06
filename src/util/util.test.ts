import { splitTrackNumber, encodePathParameter } from ".";

describe("audio path encoding", () => {
  test("encodes only parameter", () => {
    const res = encodePathParameter("/0/audio/test?#");
    expect(res).toEqual("/0/audio/test%3F%23");
  });
});

describe("splitTrackNumber", () => {
  it("убирает префикс номера и отдаёт число", () => {
    expect(splitTrackNumber("01 - Rolling in the Deep")).toEqual({ name: "Rolling in the Deep", number: 1 });
    expect(splitTrackNumber("12. Война")).toEqual({ name: "Война", number: 12 });
    expect(splitTrackNumber("7_Звезда")).toEqual({ name: "Звезда", number: 7 });
  });

  it("тег track важнее префикса", () => {
    expect(splitTrackNumber("01 - Song", "5")).toEqual({ name: "Song", number: 5 });
    expect(splitTrackNumber("Song", 2)).toEqual({ name: "Song", number: 2 });
  });

  it("не трогает имена без префикса и названия из цифр", () => {
    expect(splitTrackNumber("Группа крови")).toEqual({ name: "Группа крови", number: undefined });
    expect(splitTrackNumber("1979")).toEqual({ name: "1979", number: undefined });
    expect(splitTrackNumber("99 Problems")).toEqual({ name: "99 Problems", number: undefined });
  });
});

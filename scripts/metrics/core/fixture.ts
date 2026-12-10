export const SOURCE_FILES = 40;
const SOURCE_LINES = 60;
export const sourceFile = (index: number) =>
  Array.from({ length: SOURCE_LINES }, (_, line) =>
    line % 10 === 0
      ? `export function helper${index}_${line}(input: ReadonlyArray<number>) {`
      : line % 10 === 9
        ? "}"
        : `  const value${line} = input.map((entry) => entry * ${line}).filter(Boolean);`,
  ).join("\n") + "\n";

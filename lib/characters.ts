export type Character = "sam" | "tish";

export const isCharacter = (value: unknown): value is Character =>
  value === "sam" || value === "tish";

export const characterOrDefault = (value: unknown): Character =>
  isCharacter(value) ? value : "sam";

const fileEscape = (value: string, keepSlashes: boolean) =>
  Array.from(new TextEncoder().encode(value), (byte) => {
    const char = String.fromCharCode(byte);
    return /[A-Za-z0-9._~-]/.test(char) || (keepSlashes && char === "/")
      ? char
      : "%" + byte.toString(16).padStart(2, "0");
  }).join("");

/** A printf command that prints the OSC 8 bytes from GNU ls --hyperlink=always --quoting-style=literal. */
export const gnuLsFileLink = (absolutePath: string, name: string, hostname = "") => {
  const uri = "file://" + fileEscape(hostname, false) + fileEscape(absolutePath, true);
  const label = name.replaceAll("'", "'\\''");
  return "printf '\\033]8;;%s\\a%s\\033]8;;\\a\\n' '" + uri + "' '" + label + "'";
};

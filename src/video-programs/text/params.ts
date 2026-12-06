export type TextParams = {
  readonly text: string;
  /** The value of the CSS `font` property of the text. */
  readonly font: string;
  /** The value of the CSS `color` property of the text. */
  readonly color: string;
};

export const text1: TextParams = {
  text: "moni",
  font: "200px Futura, 'Century Gothic', 'URW Gothic', sans-serif",
  color: "#fff",
};

export const text2: TextParams = {
  text: "<canvas>",
  font: "120px 'M PLUS 1 Code', Menlo, monospace",
  color: "#fff",
};

export const text3: TextParams = {
  text: "navigator.gpu",
  font: "120px 'M PLUS 1 Code', Menlo, monospace",
  color: "#fff",
};

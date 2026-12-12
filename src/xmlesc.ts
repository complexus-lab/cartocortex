// Escaping for XML text and attribute values, shared by every XML or SVG writer.

/** Text for XML content or an attribute value: the five predefined entities, and the control characters XML 1.0 forbids removed. */
export const escXml = (s: string) =>
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

/** The same for an attribute value that must keep its tabs and line breaks: a parser turns literal ones into spaces. */
export const escXmlAttr = (s: string) => escXml(s).replace(/[\t\n\r]/g, (c) => `&#x${c.charCodeAt(0).toString(16).toUpperCase()};`);

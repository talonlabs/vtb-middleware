const PASSWORD_LABEL = String.raw`(?:["']?(?:\b(?:password|passwd|pwd|passphrase)\b|\u5bc6\u7801|\u53e3\u4ee4|\u5bc6\u94a5)["']?)`;
const PASSWORD_SEPARATOR = String.raw`(?:\s*[:=\uFF1A\uFF1D]\s*|\s+(?:is)\s+|\s*(?:\u662f|\u4e3a)\s*)`;
const PASSWORD_QUOTED_VALUE = String.raw`(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\u201C(?:\\.|[^\u201D\\])*\u201D|\u300C(?:\\.|[^\u300D\\])*\u300D)`;
const PASSWORD_VALUE = String.raw`(?:${PASSWORD_QUOTED_VALUE}|\S+)`;
const PASSWORD_SOURCE = `${PASSWORD_LABEL}(?:${PASSWORD_SEPARATOR}${PASSWORD_VALUE}|\\s+(?=${PASSWORD_QUOTED_VALUE}|\\S*(?:\\d|[^\\w\\s]))${PASSWORD_VALUE})`;

export function redactPasswordSecrets(value: string, replacement = "[redacted]"): string {
  return value.replace(new RegExp(PASSWORD_SOURCE, "gi"), replacement);
}

export class ProtocolValidationError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(message);
    this.name = "ProtocolValidationError";
    this.issues = issues;
  }
}

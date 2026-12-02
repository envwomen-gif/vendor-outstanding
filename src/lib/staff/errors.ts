/** A problem in a salary file or in the STAFF tab. `details` has one line for each bad row. */
export class StaffError extends Error {
  readonly details: string[];

  constructor(message: string, details: string[] = []) {
    super(message);
    this.name = "StaffError";
    this.details = details;
  }
}

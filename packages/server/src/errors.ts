/** Thrown by every stub. Replace the throw with the real code in the module's own branch. */
export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`Not implemented yet: ${what}`);
    this.name = "NotImplementedError";
  }
}

/** An error with an HTTP status and a message that is safe to show to the person using the app. */
export class HttpError extends Error {
  constructor(
    public status: 400 | 401 | 404 | 409 | 410 | 413 | 415 | 422 | 429 | 502 | 503,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

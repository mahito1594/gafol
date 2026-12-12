import * as v from "valibot";
import { err, ok, type Result } from "./result.ts";

/** A parse failure at a system boundary (CLI flags, JSON files, HTTP bodies, log lines). */
export type ParseError = { readonly kind: "parse_error"; readonly message: string };

/**
 * Parse untrusted input into a typed value.
 *
 * Boundaries call this once; everything downstream receives the parsed
 * (branded) type and never re-validates.
 */
export const parseWith = <S extends v.GenericSchema>(
  schema: S,
  input: unknown,
  context?: string,
): Result<v.InferOutput<S>, ParseError> => {
  const result = v.safeParse(schema, input);
  if (result.success) return ok(result.output);
  const message = result.issues
    .map((issue) => {
      const path = v.getDotPath(issue);
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");
  return err({ kind: "parse_error", message: context ? `${context}: ${message}` : message });
};

/** Parse a JSON string; a syntax error becomes a ParseError instead of an exception. */
export const parseJson = (text: string, context?: string): Result<unknown, ParseError> => {
  try {
    return ok(JSON.parse(text) as unknown);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    return err({ kind: "parse_error", message: context ? `${context}: ${reason}` : reason });
  }
};

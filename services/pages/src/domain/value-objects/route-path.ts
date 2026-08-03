import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

const PATH_PATTERN = /^\/[a-zA-Z0-9\-_/:.]*$/;

interface RoutePathProps {
  readonly value: string;
}

/** A page route path — must start with `/` and contain only URL-safe route characters (`:param` allowed). */
export class RoutePath extends ValueObject<RoutePathProps> {
  static create(value: string): Result<RoutePath, ValidationError> {
    const trimmed = value.trim();
    if (!PATH_PATTERN.test(trimmed)) return err(new ValidationError("Invalid route", [{ field: "path", message: `"${value}" is not a valid route path` }]));
    return ok(new RoutePath({ value: trimmed }));
  }

  static from(value: string): RoutePath {
    return new RoutePath({ value });
  }

  get value(): string { return this.props.value; }
  /** True when the route contains a dynamic segment (e.g. `/blog/:slug`). */
  get isDynamic(): boolean { return this.props.value.includes(":"); }
}

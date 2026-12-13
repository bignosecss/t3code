import {
  Children,
  cloneElement,
  isValidElement,
  useId,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";

import { cn } from "~/lib/utils";

interface FieldProps extends Omit<ComponentProps<"div">, "children"> {
  /** Visible label, associated with the control. */
  label: ReactNode;
  /** Optional help text, referenced by `aria-describedby`. */
  description?: ReactNode;
  /** Validation message; marks the control invalid. */
  error?: ReactNode;
  required?: boolean;
  /** Exactly one form control. */
  children: ReactElement;
}

function FieldLabel({
  className,
  required = false,
  children,
  ...props
}: ComponentProps<"label"> & { required?: boolean }) {
  return (
    <label
      className={cn("text-sm font-medium text-foreground", className)}
      data-slot="field-label"
      {...props}
    >
      {children}
      {required ? (
        <span aria-hidden className="text-destructive">
          {" "}
          *
        </span>
      ) : null}
    </label>
  );
}

function FieldDescription({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      className={cn("text-xs text-muted-foreground", className)}
      data-slot="field-description"
      {...props}
    />
  );
}

function FieldError({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      className={cn("text-xs text-destructive", className)}
      data-slot="field-error"
      role="alert"
      {...props}
    />
  );
}

/** Wires one label, description, and error message to a single form control. */
function Field({
  label,
  description,
  error,
  required = false,
  children,
  className,
  id,
  ref,
  ...props
}: FieldProps & { ref?: Ref<HTMLDivElement> }) {
  const autoId = useId();
  const controlId = id ?? `field-${autoId}`;
  const descriptionId = description !== undefined ? `${controlId}-description` : undefined;
  const hasError = error !== undefined && error !== null && error !== false && error !== "";
  const errorId = hasError ? `${controlId}-error` : undefined;

  const child = Children.only(children);
  if (!isValidElement<Record<string, unknown>>(child)) {
    throw new Error("Field expects exactly one form control");
  }
  const childProps = child.props;
  const existingDescribedBy =
    typeof childProps["aria-describedby"] === "string" ? childProps["aria-describedby"] : undefined;
  const describedBy =
    [existingDescribedBy, descriptionId, errorId].filter(Boolean).join(" ") || undefined;
  const existingId = typeof childProps.id === "string" ? childProps.id : undefined;

  const control = cloneElement(child, {
    id: existingId ?? controlId,
    "aria-describedby": describedBy,
    "aria-invalid": hasError ? true : childProps["aria-invalid"],
    "aria-required": required ? true : childProps["aria-required"],
  });

  return (
    <div ref={ref} className={cn("flex flex-col gap-1.5", className)} data-slot="field" {...props}>
      <FieldLabel htmlFor={existingId ?? controlId} required={required}>
        {label}
      </FieldLabel>
      {control}
      {description !== undefined ? (
        <FieldDescription id={descriptionId}>{description}</FieldDescription>
      ) : null}
      {hasError ? <FieldError id={errorId}>{error}</FieldError> : null}
    </div>
  );
}

export { Field, FieldDescription, FieldError, FieldLabel, type FieldProps };

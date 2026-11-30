// Connects zod schemas to react-hook-form, and maps server field errors onto a form.

export function zodResolver(schema) {
  return async (values) => {
    const result = await schema.safeParseAsync(values);
    if (result.success) return { values: result.data, errors: {} };
    const errors = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".");
      if (!errors[key]) errors[key] = { type: issue.code, message: issue.message };
    }
    return { values: {}, errors };
  };
}

/** Puts ApiError.fields onto the form; returns true if any were applied. */
export function applyServerErrors(error, setError) {
  if (!error?.fields) return false;
  for (const [name, message] of Object.entries(error.fields)) setError(name, { type: "server", message });
  return true;
}

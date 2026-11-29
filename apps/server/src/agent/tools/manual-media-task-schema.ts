import { z } from "zod";

export function manualMediaTaskSchema<Shape extends z.ZodRawShape>(
  taskSchema: z.ZodObject<Shape>,
  generationSchema: z.ZodObject,
) {
  const generationFields = generationSchema.shape;
  const taskFields = taskSchema.shape;
  // LangChain emits a strict declaration from the task shape; tolerate known extras only at runtime.
  return taskSchema.catchall(z.unknown()).superRefine((input, ctx) => {
    const keys = [];
    for (const key of Object.keys(input)) {
      if (Object.hasOwn(taskFields, key)) continue;
      if (Object.hasOwn(generationFields, key)) delete input[key];
      else keys.push(key);
    }
    if (keys.length) ctx.addIssue({ code: "unrecognized_keys", keys });
  });
}

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { expect, it } from "vitest";

it.skipIf(process.env.LOOMIC_TEST_CANVAS_RLS !== "1")(
  "enforces canvas membership for updates and both storage path formats",
  async () => {
    const client = new pg.Client({
      connectionString: process.env.SUPABASE_DB_URL,
      connectionTimeoutMillis: 8000,
    });
    await client.connect();
    try {
      await client.query("begin");
      const migration = await readFile(
        new URL(
          "../../../../../supabase/migrations/20261015000001_canvas_file_member_access.sql",
          import.meta.url,
        ),
        "utf8",
      );
      await client.query(migration);
      const [owner, member, outsider, workspace, project, canvas] = Array.from(
        { length: 6 },
        () => randomUUID(),
      );
      for (const id of [owner, member, outsider]) {
        await client.query(
          "insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, '{}')",
          [id, `${id}@canvas-rls.example.test`],
        );
      }
      await client.query(
        "insert into public.workspaces (id, type, name, owner_user_id) values ($1, 'team', 'Canvas RLS test', $2)",
        [workspace, owner],
      );
      await client.query(
        "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member')",
        [workspace, owner, member],
      );
      await client.query(
        "insert into public.projects (id, workspace_id, name, slug) values ($1, $2, 'Canvas RLS test', $3)",
        [project, workspace, project],
      );
      await client.query(
        "insert into public.canvases (id, project_id, name, content) values ($1, $2, 'Canvas RLS test', '{}')",
        [canvas, project],
      );
      const paths = [
        `${workspace}/canvas-files/${canvas}/image.png`,
        `canvas-files/${canvas}/legacy.png`,
      ];
      await client.query("set local role authenticated");
      await client.query(
        "select set_config('request.jwt.claim.sub', $1, true)",
        [member],
      );
      expect(
        (
          await client.query(
            "update public.canvases set content = '{\"elements\":[]}' where id = $1 returning id",
            [canvas],
          )
        ).rowCount,
      ).toBe(1);
      for (const path of paths) {
        expect(
          (
            await client.query(
              "insert into storage.objects (bucket_id, name) values ('project-assets', $1) returning id",
              [path],
            )
          ).rowCount,
        ).toBe(1);
        expect(
          (
            await client.query(
              "update storage.objects set metadata = '{}' where bucket_id = 'project-assets' and name = $1 returning id",
              [path],
            )
          ).rowCount,
        ).toBe(1);
        expect(
          (
            await client.query(
              "select id from storage.objects where bucket_id = 'project-assets' and name = $1",
              [path],
            )
          ).rowCount,
        ).toBe(1);
      }
      expect(
        (
          await client.query(
            "select private.is_canvas_file_member($1) as allowed",
            [`${randomUUID()}/canvas-files/${canvas}/wrong-workspace.png`],
          )
        ).rows[0].allowed,
      ).toBe(false);

      await client.query(
        "select set_config('request.jwt.claim.sub', $1, true)",
        [outsider],
      );
      expect(
        (
          await client.query(
            "update public.canvases set content = '{}' where id = $1 returning id",
            [canvas],
          )
        ).rowCount,
      ).toBe(0);
      for (const path of paths) {
        expect(
          (
            await client.query(
              "select id from storage.objects where bucket_id = 'project-assets' and name = $1",
              [path],
            )
          ).rowCount,
        ).toBe(0);
        expect(
          (
            await client.query(
              "update storage.objects set metadata = '{}' where bucket_id = 'project-assets' and name = $1 returning id",
              [path],
            )
          ).rowCount,
        ).toBe(0);
        await client.query("savepoint denied_insert");
        await expect(
          client.query(
            "insert into storage.objects (bucket_id, name) values ('project-assets', $1)",
            [path.replace(".png", "-denied.png")],
          ),
        ).rejects.toMatchObject({ code: "42501" });
        await client.query("rollback to savepoint denied_insert");
      }
      await client.query("set local role anon");
      expect(
        (
          await client.query(
            "select id from storage.objects where bucket_id = 'project-assets' and name = any($1)",
            [paths],
          )
        ).rowCount,
      ).toBe(0);
    } finally {
      await client.query("rollback");
      await client.end();
    }
  },
  15000,
);

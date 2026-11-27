"""Apply schema.sql and the data migrations to the database named by the environment.

    python -m app.migrate        # D1 when D1_DATABASE_ID is set, otherwise the local SQLite file

Run it before deploying a release that changes the schema. Take a D1 export first (wrangler d1 export), because the
attachments table is rebuilt once to allow the new 'permohonan' file category.
"""

from .seed import apply_schema

if __name__ == "__main__":
    apply_schema()
    print("Schema and migrations applied.")

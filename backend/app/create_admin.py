"""Create an Admin account, or reset its password, on the database named by the environment.

    ADMIN_PASSWORD='...' python -m app.create_admin admin "Nama Lengkap"

The username is the first argument and the full name the second (default: Administrator). Use this once after deploying the
release with ijin: until an Admin exists, nobody can manage users or ijin. The password is read from ADMIN_PASSWORD
(or asked for), never from the command line, and it is stored hashed.
"""

import getpass
import os
import sys

from .auth import hash_password
from .db import get_db, migrate


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit("usage: python -m app.create_admin <username> [full name]")
    username = sys.argv[1].strip().lower()
    name = sys.argv[2].strip() if len(sys.argv) > 2 else "Administrator"
    password = os.environ.get("ADMIN_PASSWORD") or getpass.getpass("Password: ")
    if len(password) < 8:
        sys.exit("The password needs at least 8 characters.")
    db = get_db()
    migrate(db)
    if db.query("SELECT 1 FROM users WHERE username = ?", [username]):
        db.query("UPDATE users SET role = 'admin', name = ?, password_hash = ? WHERE username = ?", [name, hash_password(password), username])
        print(f"{username} is now an Admin and its password was reset.")
    else:
        db.query("INSERT INTO users (username, name, role, password_hash) VALUES (?, ?, 'admin', ?)", [username, name, hash_password(password)])
        print(f"Admin {username} created.")


if __name__ == "__main__":
    main()

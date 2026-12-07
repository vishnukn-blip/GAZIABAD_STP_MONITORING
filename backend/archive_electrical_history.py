"""Archive completed IST-day electrical readings from staging to history."""

import os

from electrical_archive import archive_pending_electrical_data


DB_DIR = os.getenv("DB_DIR", os.path.join(os.path.dirname(__file__), "data"))
DB_PATH = os.path.join(DB_DIR, "stp_config.db")


if __name__ == "__main__":
    archived = archive_pending_electrical_data(DB_PATH)
    print(f"Archived {archived} electrical readings to electrical_history")

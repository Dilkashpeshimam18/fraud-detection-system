from src.database.connection import (
    check_database_connection,
    engine,
)

if __name__ == "__main__":
    print("Testing PostgreSQL connection...")

    if check_database_connection():
        print("SUCCESS: PostgreSQL connection established.")

        with engine.connect() as connection:
            result = connection.exec_driver_sql(
                "SELECT current_database(), current_user, version()"
            )
            print("Database details:", result.fetchone())
    else:
        raise SystemExit("FAILED: Could not connect to PostgreSQL.")

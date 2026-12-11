from src.database.connection import check_database_connection

if check_database_connection():
    print("PostgreSQL connection successful!")
else:
    raise SystemExit("PostgreSQL connection failed.")

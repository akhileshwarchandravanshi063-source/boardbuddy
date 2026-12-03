export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl:
    process.env.DATABASE_URL ?? 'postgres://boardbuddy:boardbuddy@localhost:5433/boardbuddy',
  production: process.env.NODE_ENV === 'production',
  sessionDays: 30,
};

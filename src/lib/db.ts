import { Pool } from "pg";

// Pool de connexions à Neon, partagé par toutes les routes de l'API
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

export default pool;

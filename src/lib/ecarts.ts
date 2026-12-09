import "server-only";
import pool from "@/lib/db";
import type { AnomaliesCorrige } from "@/lib/import-corrige";

// Numéros des questions où l'IA n'était pas d'accord avec le dernier corrigé validé
export async function questionsEnEcart(epreuveId: number): Promise<number[]> {
  const res = await pool.query(
    `SELECT anomalies FROM imports_ia
     WHERE epreuve_id = $1 AND type = 'corrige' AND statut = 'valide'
       -- un corrigé validé avant le dernier remplacement du sujet ne compte plus
       AND valide_le >= COALESCE((SELECT MAX(valide_le) FROM imports_ia
                                  WHERE epreuve_id = $1 AND type = 'sujet' AND statut = 'valide'), '-infinity')
     ORDER BY id DESC LIMIT 1`,
    [epreuveId]
  );
  const anomalies = res.rows[0]?.anomalies as AnomaliesCorrige | undefined;
  return anomalies?.ecarts.map((e) => e.numero) ?? [];
}

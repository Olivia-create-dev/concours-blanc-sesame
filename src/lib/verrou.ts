import "server-only";
import pool from "@/lib/db";

// Un concours clos est verrouillé : plus aucune modification d'horaire, de question, de corrigé ou d'inscription
export async function concoursClos(concoursId: number) {
  const res = await pool.query("SELECT statut FROM concours WHERE id = $1", [concoursId]);
  return res.rows[0]?.statut === "clos";
}

// Concours déjà clos au moins une fois : le corrigé a été publié, plus aucune composition ne peut être rouverte
export async function dejaPublie(concoursId: number) {
  const res = await pool.query("SELECT clos_le FROM concours WHERE id = $1", [concoursId]);
  return res.rows[0]?.clos_le != null;
}

// Heure de fin de la dernière épreuve encore attendue : dernier créneau des sessions où des élèves sont inscrits
export async function finDesSessions(concoursId: number): Promise<Date | null> {
  const res = await pool.query(
    `SELECT MAX(cr.debut + e.duree_min * interval '1 minute') AS fin
     FROM creneaux cr JOIN epreuves e ON e.id = cr.epreuve_id
     WHERE e.concours_id = $1
       AND cr.session IN (SELECT DISTINCT session FROM inscriptions WHERE concours_id = $1)`,
    [concoursId]
  );
  return res.rows[0]?.fin ? new Date(res.rows[0].fin) : null;
}

// Même vérification, à partir d'une épreuve
export async function epreuveVerrouillee(epreuveId: number) {
  const res = await pool.query(
    "SELECT c.statut FROM epreuves e JOIN concours c ON c.id = e.concours_id WHERE e.id = $1",
    [epreuveId]
  );
  return res.rows[0]?.statut === "clos";
}

// Inscriptions closes dès que la session principale a commencé (ou si le corrigé a déjà été publié) ; un brouillon reste ouvert
export async function inscriptionsFermees(concoursId: number) {
  const res = await pool.query(
    `SELECT c.statut, c.clos_le,
            (SELECT MIN(cr.debut) FROM creneaux cr JOIN epreuves e ON e.id = cr.epreuve_id
             WHERE e.concours_id = c.id AND cr.session = 'principale') <= now() AS commence
     FROM concours c WHERE c.id = $1`,
    [concoursId]
  );
  const c = res.rows[0];
  if (!c) return true;
  return c.statut !== "brouillon" && (c.clos_le != null || c.statut === "clos" || c.commence === true);
}

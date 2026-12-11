-- Schéma de la base concours-blanc-sesame (16 tables)

-- Supprime les tables existantes pour pouvoir relancer le script pendant le développement
DROP TABLE IF EXISTS journal, resultats_ecoles, resultats_notes, reponses, copies, imports_ia,
  questions, contextes, inscriptions, creneaux, epreuves, coefficients, concours, matieres, ecoles, users CASCADE;

-- Comptes de l'équipe et des élèves
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  nom VARCHAR(100) NOT NULL,
  prenom VARCHAR(100) NOT NULL,
  role VARCHAR(10) NOT NULL CHECK (role IN ('admin', 'eleve')),
  mot_de_passe_hash TEXT, -- équipe uniquement
  code_acces_hash TEXT, -- élèves uniquement
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Écoles utilisées pour le classement
CREATE TABLE ecoles (
  id SERIAL PRIMARY KEY,
  nom VARCHAR(100) NOT NULL UNIQUE,
  actif BOOLEAN NOT NULL DEFAULT true
);

-- Les 6 matières SESAME et leur ordre de passage
CREATE TABLE matieres (
  id SERIAL PRIMARY KEY,
  nom VARCHAR(100) NOT NULL UNIQUE,
  ordre SMALLINT NOT NULL UNIQUE
);

-- Un concours blanc
CREATE TABLE concours (
  id SERIAL PRIMARY KEY,
  nom VARCHAR(255) NOT NULL,
  statut VARCHAR(20) NOT NULL DEFAULT 'brouillon'
    CHECK (statut IN ('brouillon', 'publie', 'rattrapage', 'clos')),
  clos_le TIMESTAMPTZ,
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Coefficient d'une matière pour une école, propre à chaque concours
CREATE TABLE coefficients (
  concours_id INTEGER NOT NULL REFERENCES concours(id) ON DELETE CASCADE,
  ecole_id INTEGER NOT NULL REFERENCES ecoles(id),
  matiere_id INTEGER NOT NULL REFERENCES matieres(id),
  coef INTEGER NOT NULL CHECK (coef >= 0),
  PRIMARY KEY (concours_id, ecole_id, matiere_id)
);

-- Une matière dans un concours, avec sa durée et son barème
CREATE TABLE epreuves (
  id SERIAL PRIMARY KEY,
  concours_id INTEGER NOT NULL REFERENCES concours(id) ON DELETE CASCADE,
  matiere_id INTEGER NOT NULL REFERENCES matieres(id),
  ordre SMALLINT NOT NULL, -- ordre de passage, propre à chaque concours
  duree_min INTEGER NOT NULL CHECK (duree_min > 0),
  nb_questions INTEGER NOT NULL CHECK (nb_questions > 0),
  points_bonne NUMERIC(4, 2) NOT NULL DEFAULT 1,
  points_mauvaise NUMERIC(4, 2) NOT NULL DEFAULT -0.25,
  statut VARCHAR(20) NOT NULL DEFAULT 'brouillon' CHECK (statut IN ('brouillon', 'valide')),
  UNIQUE (concours_id, matiere_id)
);

-- Heure de début d'une épreuve, en session principale ou en rattrapage
CREATE TABLE creneaux (
  id SERIAL PRIMARY KEY,
  epreuve_id INTEGER NOT NULL REFERENCES epreuves(id) ON DELETE CASCADE,
  session VARCHAR(20) NOT NULL CHECK (session IN ('principale', 'rattrapage')),
  debut TIMESTAMPTZ NOT NULL, -- fin = debut + duree_min de l'épreuve
  UNIQUE (epreuve_id, session)
);

-- Élèves convoqués à un concours, et dans quelle session
CREATE TABLE inscriptions (
  concours_id INTEGER NOT NULL REFERENCES concours(id) ON DELETE CASCADE,
  eleve_id INTEGER NOT NULL REFERENCES users(id),
  session VARCHAR(20) NOT NULL DEFAULT 'principale' CHECK (session IN ('principale', 'rattrapage')),
  PRIMARY KEY (concours_id, eleve_id)
);

-- Texte partagé par plusieurs questions (dossier documentaire, texte d'anglais)
CREATE TABLE contextes (
  id SERIAL PRIMARY KEY,
  epreuve_id INTEGER NOT NULL REFERENCES epreuves(id) ON DELETE CASCADE,
  titre VARCHAR(255),
  contenu TEXT NOT NULL
);

-- Questions validées d'une épreuve
CREATE TABLE questions (
  id SERIAL PRIMARY KEY,
  epreuve_id INTEGER NOT NULL REFERENCES epreuves(id) ON DELETE CASCADE,
  numero INTEGER NOT NULL,
  contexte_id INTEGER REFERENCES contextes(id) ON DELETE SET NULL, -- vide si pas de texte partagé
  enonce TEXT NOT NULL,
  choix_a TEXT NOT NULL,
  choix_b TEXT NOT NULL,
  choix_c TEXT NOT NULL,
  choix_d TEXT NOT NULL,
  bonne_reponse CHAR(1) CHECK (bonne_reponse IN ('A', 'B', 'C', 'D')), -- vide tant que le corrigé n'est pas validé
  explication TEXT,
  UNIQUE (epreuve_id, numero)
);

-- Ce que l'IA a extrait ou rédigé, en attente de validation humaine
CREATE TABLE imports_ia (
  id SERIAL PRIMARY KEY,
  epreuve_id INTEGER NOT NULL REFERENCES epreuves(id) ON DELETE CASCADE,
  type VARCHAR(20) NOT NULL CHECK (type IN ('sujet', 'corrige', 'explications')),
  fichier_nom VARCHAR(255), -- vide pour les explications rédigées par l'IA
  json_extrait JSONB NOT NULL,
  anomalies JSONB, -- contrôles automatiques et écarts de la double vérification
  statut VARCHAR(20) NOT NULL DEFAULT 'a_valider' CHECK (statut IN ('a_valider', 'valide', 'rejete')),
  valide_par INTEGER REFERENCES users(id),
  valide_le TIMESTAMPTZ,
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- La copie d'un élève pour une épreuve
CREATE TABLE copies (
  id SERIAL PRIMARY KEY,
  eleve_id INTEGER NOT NULL REFERENCES users(id),
  epreuve_id INTEGER NOT NULL REFERENCES epreuves(id) ON DELETE CASCADE,
  creneau_id INTEGER NOT NULL REFERENCES creneaux(id),
  commencee_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  rendue_le TIMESTAMPTZ, -- vide tant que la copie n'est pas rendue
  mode_rendu VARCHAR(10) CHECK (mode_rendu IN ('manuel', 'auto')),
  UNIQUE (eleve_id, epreuve_id)
);

-- Le choix de l'élève pour chaque question
CREATE TABLE reponses (
  copie_id INTEGER NOT NULL REFERENCES copies(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  choix CHAR(1) CHECK (choix IN ('A', 'B', 'C', 'D')), -- vide = sans réponse
  enregistree_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (copie_id, question_id)
);

-- Notes définitives, écrites à la clôture du concours
CREATE TABLE resultats_notes (
  concours_id INTEGER NOT NULL REFERENCES concours(id) ON DELETE CASCADE,
  eleve_id INTEGER NOT NULL REFERENCES users(id),
  matiere_id INTEGER NOT NULL REFERENCES matieres(id),
  note NUMERIC(5, 2) NOT NULL CHECK (note BETWEEN 0 AND 20),
  PRIMARY KEY (concours_id, eleve_id, matiere_id)
);

-- Moyennes et rangs définitifs par école, écrits à la clôture
CREATE TABLE resultats_ecoles (
  concours_id INTEGER NOT NULL REFERENCES concours(id) ON DELETE CASCADE,
  eleve_id INTEGER NOT NULL REFERENCES users(id),
  ecole_id INTEGER NOT NULL REFERENCES ecoles(id),
  moyenne NUMERIC(5, 2), -- vide si non classé
  rang INTEGER, -- vide si non classé
  statut VARCHAR(20) NOT NULL CHECK (statut IN ('classe', 'non_classe')),
  PRIMARY KEY (concours_id, eleve_id, ecole_id)
);

-- Historique des modifications sensibles
CREATE TABLE journal (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  concours_id INTEGER REFERENCES concours(id) ON DELETE CASCADE, -- concours concerné, pour l'afficher sur son tableau de bord
  action VARCHAR(100) NOT NULL,
  cible VARCHAR(255) NOT NULL,
  valeur_avant TEXT,
  valeur_apres TEXT,
  date TIMESTAMPTZ NOT NULL DEFAULT now()
);

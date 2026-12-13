# Lecture

Lecteur EPUB pour iPhone, au design iOS « liquid glass » : le texte est posé sur une page de verre translucide, au-dessus d'un fond qui reprend les couleurs de la couverture du livre.

C'est une application web (PWA) : pas d'App Store, pas de serveur. Les livres restent stockés sur ton iPhone et l'appli fonctionne hors ligne.

## Installer sur iPhone

1. Ouvre l'adresse GitHub Pages du projet dans **Safari** (par ex. `https://<ton-pseudo>.github.io/lecture/`).
2. Touche le bouton **Partager**, puis **Sur l'écran d'accueil**.
3. Ouvre « Lecture » depuis l'écran d'accueil : elle s'affiche en plein écran, comme une appli.

## Utilisation

- **Importer** : bouton « + » de la bibliothèque, puis choisis un ou plusieurs fichiers `.epub` (app Fichiers, iCloud Drive, Téléchargements…).
- **Tourner les pages** : glisse vers la gauche/droite, ou touche les bords de la page. Une touche au centre affiche ou masque les barres.
- **Sommaire** : icône liste en haut. **Apparence** : bouton « Aa ».
- **Options d'un livre** (recommencer, supprimer) : bouton « ••• » ou appui long sur la couverture.
- La position de lecture est enregistrée automatiquement.

## Fonctionnalités

- Page de lecture en verre liquide (flou, reflets, transparence réglable), fond ambiant tiré de la couverture
- Thèmes Clair, Sépia, Nuit et Noir (OLED)
- Taille du texte, police (New York, Georgia, San Francisco, Arrondie), interligne, marges, justification, césure
- Mode pages (deux colonnes en paysage) ou défilement continu
- Sommaire, liens internes, images
- Progression, pages restantes et temps de lecture restant (qui s'adapte à ta vitesse)
- Hors ligne complet, bibliothèque stockée dans le navigateur (IndexedDB)

## Publier sur GitHub Pages

Dans le dépôt GitHub : **Settings › Pages › Build and deployment**, source « Deploy from a branch », branche `main`, dossier `/ (root)`. L'adresse apparaît au bout d'une minute.

## Développement

Aucune étape de compilation : ce sont des fichiers HTML, CSS et JavaScript. Pour tester sur ordinateur :

```
python3 -m http.server 8000
```

puis ouvre http://localhost:8000.

Quand tu modifies des fichiers, change `VERSION` dans `sw.js` pour que les iPhone récupèrent la nouvelle version.

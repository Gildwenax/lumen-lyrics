# Lumen Lyrics

Paroles synchronisées en plein écran pour Spotify Desktop avec Spicetify. Rubans chromés, pochette entière en léger flottement, reflet doux et bannière du morceau. Interface en français.

![Lumen Lyrics](preview.jpg)

## Installation

1. Installer Spicetify sur Spotify Desktop.
2. Télécharger [lumen-lyrics.zip](https://github.com/Gildwenax/lumen-lyrics/raw/refs/heads/main/lumen-lyrics.zip) et extraire l’archive.
3. Lancer `spicetify -c`. Dans le même dossier que le fichier de configuration, ouvrir ou créer `CustomApps`.
4. Y copier le dossier extrait `lumen-lyrics`. Vérifier que `CustomApps/lumen-lyrics/index.js`, `style.css` et `manifest.json` existent.
5. Exécuter les commandes suivantes. Spotify redémarrera.

```sh
spicetify config custom_apps lumen-lyrics
spicetify apply
```

Ouvrir Lumen Lyrics dans Spotify. Pour mettre à jour une installation existante, remplacer les trois fichiers puis exécuter `spicetify apply`.

## Commandes

- F active le plein écran.
- R ouvre les réglages, l’import .lrc, le décalage et les options graphiques.
- V bascule entre le visuel seul et le suivi automatique.
- Espace contrôle la lecture. Les flèches gauche et droite changent de titre.
- T règle le tempo manuel quand l’analyse audio est indisponible.

Les commandes se masquent après trois secondes. Déplacer la souris pour les rappeler. La pochette reste entière et flotte légèrement, sans découpe ni zoom. Les titres longs défilent dans la bannière.

## Paroles et données

Les recherches LRCLIB transmettent le titre, l’artiste, l’album et la durée du morceau à LRCLIB. Les fichiers .lrc importés restent locaux. Le suivi mot par mot exige des horodatages de mots. Les mouvements rythmiques sont simulés si l’analyse audio échoue. Le cache et les décalages sont conservés localement. Aucun jeton de compte n’est demandé.

## Désinstallation

```sh
spicetify config custom_apps lumen-lyrics-
spicetify apply
```

Après désactivation, retirer uniquement le dossier CustomApps/lumen-lyrics.

## Vérification

Build et tests locaux, dont changement de titre, synchronisation simulée, bannière et cadrage. La synchronisation à l’écoute de cette révision dans Spotify reste à vérifier.

[Documentation Spicetify](https://spicetify.app/docs/customization/custom-apps)
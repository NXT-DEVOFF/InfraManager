<p align="center">
  <img src="assets/banner.png" alt="Bannière InfraManager : console d’infrastructure Windows" width="100%" />
</p>

<p align="center">
  <img src="assets/logo.png" alt="Logo InfraManager" width="96" height="96" />
</p>

<h1 align="center">InfraManager</h1>

<p align="center">
  <strong>Toute votre infrastructure, un seul écran.</strong><br />
  Application de bureau Windows pour surveiller, piloter et déployer vos serveurs, panneaux de jeux, conteneurs, bots Discord et services web.
</p>

<p align="center">
  <img alt="Windows x64" src="https://img.shields.io/badge/Windows-x64-E5484D?style=for-the-badge&amp;logo=windows&amp;logoColor=white&amp;labelColor=0B0B0D" />
  <img alt="Electron" src="https://img.shields.io/badge/Electron-45-47848F?style=for-the-badge&amp;logo=electron&amp;logoColor=white&amp;labelColor=0B0B0D" />
  <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&amp;logo=react&amp;logoColor=0B0B0D&amp;labelColor=0B0B0D" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&amp;logo=typescript&amp;logoColor=white&amp;labelColor=0B0B0D" />
  <img alt="Licence MIT" src="https://img.shields.io/badge/Licence-MIT-63B391?style=for-the-badge&amp;labelColor=0B0B0D" />
</p>

## Présentation

InfraManager est une application de bureau Windows construite avec Electron, React et TypeScript. Elle rassemble la supervision et le pilotage de votre infrastructure dans une seule interface : Proxmox, panneaux de jeux, VPS, Docker, bots Discord et sites web.

L’application fonctionne en local. Elle se connecte directement aux API de vos services, sans compte en ligne ni serveur intermédiaire. Les clés, jetons et mots de passe restent chiffrés sur votre PC.

## Aperçu

<p align="center">
  <img src="assets/screenshot-overview.png" alt="Capture d’écran d’InfraManager : la Vue d’ensemble au premier lancement" width="100%" />
</p>

<p align="center">
  <em>Vue d’ensemble au premier lancement, avec un dossier de données vide.</em>
</p>

## Ce que fait InfraManager

| Domaine | Ce qu’InfraManager affiche | Ce que vous pouvez faire |
| --- | --- | --- |
| **Proxmox VE** | Nœuds, CPU, mémoire, uptime, machines virtuelles et conteneurs LXC. | Démarrer, arrêter, redémarrer ou forcer l’arrêt d’une VM ou d’un LXC. Créer une VM ou un conteneur. Gérer les sauvegardes (snapshots) : créer, restaurer, supprimer. |
| **Pterodactyl** | Serveurs de jeux, état, ressources en direct, nœuds et compte client. | Démarrer, arrêter, redémarrer ou forcer l’arrêt. Ouvrir la console en direct et envoyer des commandes. Créer un serveur avec un œuf, une allocation et des variables. |
| **Calagopus** | Serveurs de jeux, état et ressources. | Démarrer, arrêter, redémarrer ou forcer l’arrêt. Ouvrir la console (journaux et commandes). |
| **FeatherPanel** | Serveurs de jeux, état et ressources. | Démarrer, arrêter, redémarrer ou forcer l’arrêt. Ouvrir la console (journaux et commandes). Créer un serveur. |
| **VPS et accès SSH** | Système, noyau, uptime, charge, mémoire, disques et adresses IP. | Ouvrir un terminal SSH interactif dans l’application. |
| **Docker Engine** | Conteneurs, images, ports, version du moteur et informations de l’hôte. | Démarrer, arrêter ou redémarrer un conteneur. Lire les 300 dernières lignes de journaux. |
| **Bot Discord** | Identité du bot, serveurs rejoints, salons, rôles, membres, bannissements, messages, invitations et commandes slash. | Gérer les salons (création, renommage, suppression, limite vocale, permissions), les rôles, les membres (rôles, pseudo, exclusion temporaire, expulsion, bannissement), les messages, les invitations, les commandes slash et le profil. Déplacer un membre en vocal. Lancer un diagnostic des permissions (jeton, autorisations, salons, hiérarchie). |
| **Webhook Discord** | Nom, salon et serveur associés. | Envoyer un message de test ou une notification dans le salon. |
| **Site ou API HTTP** | Code de réponse, latence, redirection, type de contenu et présence d’un mot-clé. | Vérifier la disponibilité d’un service. |
| **Déploiement** | Derniers déploiements réussis. | Créer une VM ou un conteneur Proxmox, un serveur Pterodactyl ou FeatherPanel. Pour Calagopus, ouvrir le formulaire du panneau. |
| **Diagnostic réseau** | Résolution DNS (IPv4, IPv6, CNAME, MX, NS), test de port TCP, vérification HTTP. | Tester un nom de domaine, un port ou une URL depuis ce PC. |
| **Journal et paramètres** | Journal d’activité (400 derniers événements), état du coffre local. | Régler l’actualisation automatique (30 s, 60 s, 2 min, 5 min ou désactivée), ouvrir le dossier de données. |

## Comment ça fonctionne

InfraManager est une application Electron à deux processus :

- le **processus principal** (Node.js) garde les identifiants, appelle les API, gère les connexions SSH, les consoles de jeux, le déploiement et le stockage local ;
- l’**interface** (React) affiche les données et envoie les actions par un pont IPC sécurisé.

```mermaid
flowchart LR
    UI["Interface React (renderer isolé)"] -->|IPC sécurisé| MAIN["Processus principal Electron"]
    MAIN --> ADAPTERS["Adaptateurs de services"]
    ADAPTERS -->|"API REST, SSH, WebSocket"| SERVICES["Proxmox · panneaux de jeux · VPS · Docker · Discord · HTTP"]
    MAIN --> STORE["Coffre local chiffré (AppData)"]
    MAIN --> LOG["Journal d’activité"]
```

### 1. Ajouter une intégration

1. Cliquez sur **Ajouter une intégration** et choisissez le service (Proxmox, Pterodactyl, Calagopus, FeatherPanel, VPS/SSH, Docker, bot Discord, webhook Discord ou site HTTP).
2. Renseignez l’adresse et les identifiants demandés. Chaque fiche explique où créer la clé ou le jeton (ou comment préparer l’accès SSH) et propose un lien vers la documentation officielle quand elle existe.
3. Lancez le **test de connexion** : InfraManager vérifie l’accès et affiche les détails utiles (version, compte, nombre de serveurs…).
4. Les secrets sont chiffrés avant d’être enregistrés. Ils ne sont jamais renvoyés à l’interface ni écrits dans le journal.

### 2. Surveiller

À chaque actualisation, le processus principal interroge les services configurés et prépare un instantané pour chacun :

- **En ligne** : le service répond normalement ;
- **Dégradé** : le service répond, mais avec un avertissement (nœud hors ligne, mot-clé absent, ressources indisponibles…) ;
- **Hors ligne** : la connexion a échoué, avec la cause exacte du problème.

La **Vue d’ensemble** affiche le nombre d’intégrations, les ressources pilotées (VM, LXC, serveurs de jeux, conteneurs), les services en ligne et la latence moyenne. L’actualisation automatique se règle dans **Paramètres** (30 s, 60 s, 2 min, 5 min ou désactivée) et ne s’exécute que lorsque la fenêtre est visible. Le bouton **Actualiser** relance un contrôle manuel (hors actualisation en cours).

### 3. Piloter

Les actions passent par le processus principal, qui appelle l’API du service concerné. Les actions sensibles (arrêt, redémarrage, suppression, bannissement…) demandent une confirmation. Les actions de pilotage, de déploiement et de sauvegarde sont inscrites dans le **Journal d’activité** ; les actions Discord sont aussi envoyées au journal d’audit Discord quand l’action le permet.

- **Consoles de jeux** : Pterodactyl utilise une console en direct par WebSocket ; Calagopus et FeatherPanel lisent les journaux et envoient les commandes par leur API.
- **Terminal SSH** : le terminal interactif s’ouvre dans une fenêtre dédiée et se connecte directement au serveur. Les commandes se collent avec `Ctrl+V`, `Ctrl+Maj+V`, `Maj+Inser` ou un clic droit.
- **Discord** : le bot est piloté avec l’API REST Discord. L’onglet **Diagnostic** vérifie le jeton, les autorisations du serveur, les permissions par salon et la hiérarchie des rôles.

### 4. Déployer et sauvegarder

La page **Déploiement** crée une VM ou un conteneur sur Proxmox, un serveur de jeux sur Pterodactyl ou FeatherPanel. Les options (nœud, stockage, ISO, modèle, œuf, allocation, variables…) sont lues directement sur le service. Pour Calagopus, l’application ouvre le formulaire de création du panneau.

Sur Proxmox, la fiche d’une VM ou d’un conteneur permet de lister, créer, restaurer et supprimer des sauvegardes (snapshots).

### 5. Garder les données en local

InfraManager n’envoie rien vers un serveur central. Les données sont stockées dans `%APPDATA%\InfraManager` :

| Fichier | Rôle |
| --- | --- |
| `integrations.json` | Intégrations configurées et secrets chiffrés. |
| `settings.json` | Paramètres de l’application (intervalle d’actualisation). |
| `activity.json` | Journal d’activité (400 derniers événements). |
| `vault.key` | Clé locale AES-256-GCM, utilisée seulement si le chiffrement du système n’est pas disponible. |
| `errors.log` | Erreurs du processus principal, avec rotation à 256 Ko. |

Le dossier peut être remplacé par la variable d’environnement `INFRAMANAGER_DATA_DIR`.

## Services pris en charge

| Service | Accès nécessaire | Remarques |
| --- | --- | --- |
| **Proxmox VE** | Jeton API (`utilisateur@royaume!nom` + secret) ou utilisateur et mot de passe. | Le jeton doit avoir les droits de lecture et de gestion (rôles PVEAdmin et PVEAuditor). Les certificats auto-signés sont acceptés en option. |
| **Pterodactyl** | Clé API client et, en option, clé API application. | La clé client donne accès aux serveurs, à la console et aux actions. La clé application ajoute la liste complète, les nœuds et la création de serveurs. |
| **Calagopus** | Clé API. | La clé doit autoriser la lecture des serveurs, le contrôle (démarrage, arrêt, redémarrage) et la console. |
| **FeatherPanel** | Clé API privée. | Une clé administrateur est nécessaire pour créer des serveurs. |
| **VPS / SSH** | Clé privée (recommandé) ou mot de passe. | Port 22 par défaut. Un compte non-root suffit pour la supervision. |
| **Docker Engine** | URL de l’API Docker (HTTP ou HTTPS). | Port 2375 en HTTP ou 2376 en HTTPS. N’exposez jamais le port 2375 sur Internet : utilisez un VPN, un pare-feu ou TLS. |
| **Bot Discord** | Jeton de bot. | Activez l’intention **Server Members** dans le portail Discord pour lire la liste des membres. Le lien d’invitation fourni demande le droit Administrateur ; ajustez les permissions dans Discord si besoin. |
| **Webhook Discord** | URL du webhook. | L’URL contient un secret d’écriture : elle est chiffrée localement et jamais affichée. |
| **Site ou API HTTP** | URL du service. | Méthode GET ou HEAD, code HTTP attendu et mot-clé optionnels. |

## Installation et lancement

Prérequis pour le développement : **Windows 10/11 x64**, **Node.js 22 ou plus récent** et **npm**.

```bash
npm install

# Développement : Vite et Electron avec rechargement de l’interface
npm run dev

# Vérification TypeScript
npm run typecheck

# Construire l’interface puis lancer Electron localement
npm run build:web
npm run start

# Générer l’installateur NSIS et la version portable dans release/
npm run build

# Régénérer les icônes de l’application (build/)
npm run icons

# Régénérer la bannière et le logo (assets/)
npm run branding
```

La commande `npm run build` produit `InfraManager-Setup-1.0.1.exe` (installateur) et `InfraManager-Portable-1.0.1.exe` (version portable) dans le dossier `release/`. Ces deux fichiers sont aussi joints à la version 1.0.1 dans la section [Releases](https://github.com/NXT-DEVOFF/InfraManager/releases) du dépôt.

## Structure du projet

```text
src/
  main/        Processus principal Electron : adaptateurs, IPC, coffre, stockage,
               consoles, terminal SSH, déploiement, diagnostic réseau et Discord
  preload/     Pont IPC sécurisé exposé à l’interface
  renderer/    Interface React : pages, composants, styles et catalogue des services
  shared/      Types partagés et définitions des permissions Discord
assets/        Bannière, logo et capture d’écran du projet
build/         Icônes de l’application et ressources electron-builder
scripts/       Scripts de développement, de build et de génération des images
```

## Sécurité

- **Chiffrement local** : les secrets sont chiffrés avec Windows DPAPI via `safeStorage` d’Electron. Si ce mécanisme n’est pas disponible, InfraManager utilise AES-256-GCM avec une clé locale `vault.key`.
- **Interface isolée** : `contextIsolation` activé, `nodeIntegration` désactivé, `sandbox` activé, politique CSP stricte, navigation et nouvelles fenêtres bloquées, permissions refusées.
- **Secrets protégés** : les clés, jetons et mots de passe ne sont jamais affichés dans l’interface ni écrits dans le journal. Ils sont déchiffrés uniquement au moment d’appeler le service configuré.
- **Fichiers locaux exclus de Git** : `.gitignore` bloque les fichiers de données, journaux, clés et fichiers d’environnement.

## Bon à savoir

- InfraManager cible **Windows x64**. Les scripts de packaging génèrent un installateur NSIS et une version portable.
- Le contrôle Discord passe par l’**API REST** : le statut en ligne, l’activité « Joue à… » et la connexion vocale du bot ne sont pas modifiables (le déplacement d’un membre entre salons vocaux est pris en charge). Les commandes slash globales peuvent mettre jusqu’à une heure avant d’apparaître. La liste des membres est limitée aux 500 premiers membres renvoyés par Discord.
- La création de serveurs **Calagopus** n’est pas disponible dans l’API : InfraManager ouvre le formulaire du panneau.
- Le projet n’a pas encore de suite de tests automatisés ni de pipeline CI.

## Auteur et licence

Développé par **Nexou** — Dev by Nexou. © 2026.

Publié sous licence MIT (voir le fichier `LICENSE`). La bannière et le logo sont dans `assets/` (`banner.png`, `logo.png` et leurs sources SVG).

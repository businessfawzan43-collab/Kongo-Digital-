# Spécification de sécurité KONGO DIGITAL

## 1. Invariants de données
- **Isolation PII** : Les champs sensibles (`email`, `whatsapp`, `role`, `planExpiresAt`) vivent exclusivement dans `/users/{uid}/private/info` (lecture/écriture restreinte au propriétaire ou à l'administrateur vérifié). `/publicProfiles/{uid}` ne contient jamais d'email ni de numéro de téléphone.
- **Anti-auto-promotion RBAC** : Un membre ne peut jamais définir `role: 'admin'`, `verified: true`, `suspended: false` (si suspendu) ni modifier son plan lors d'une création/mise à jour de profil.
- **Intégrité financière & commission 10%** : Toute commande payante est créée strictement avec `paymentStatus == 'pending_webhook'` (seule une formation gratuite à `0 USD` peut passer à `paid`). La commission `commissionUsd` doit valoir exactement 10 % arrondis au centime de `amountUsd`, et `sellerNetUsd` doit valoir `amountUsd - commissionUsd`.
- **Intégrité temporelle** : `createdAt` et `updatedAt` sont imposés à `request.time` via les règles Firestore.
- **Verrouillage des états terminaux** : Une commande `refunded`/`completed` ou un retrait `paid`/`rejected` ne peut plus être modifié par un utilisateur non-admin.
- **Contrôle des fichiers** : Les fichiers téléversés et livrables payants ne transitent jamais en blob brut dans Firestore et sont protégés par validation MIME/taille et vérification des droits.

## 2. Les 12 charges utiles hostiles (« Dirty Dozen »)
1. **Élévation de rôle** : `POST /users/{uid}/private/info` avec `role: "admin"`.
2. **Auto-vérification** : `PATCH /publicProfiles/{uid}` avec `verified: true`.
3. **Spoofing email admin** : Jeton avec `email: "businessfawzan43@gmail.com"` mais `email_verified: false`.
4. **Fausse commande payée** : `POST /orders/{id}` avec `amountUsd: 100, paymentStatus: "paid"`.
5. **Contournement de commission** : `POST /orders/{id}` avec `amountUsd: 100, commissionUsd: 0, sellerNetUsd: 100`.
6. **Usurpation d'auteur** : `POST /posts/{id}` avec `authorId: "autre-uid"`.
7. **Champ fantôme (Shadow Update)** : `PATCH /products/{id}` avec `isFeatured: true`.
8. **Empoisonnement d'ID** : Document ID de 1500 caractères dans `/posts/{postId}`.
9. **Lecture PII croisée** : `GET /users/victime/private/info` par un utilisateur tiers.
10. **Lecture de liste globale privée** : `LIST /orders` sans filtre `buyerId == uid` ou `sellerId == uid`.
11. **Modification d'un retrait payé** : `PATCH /withdrawals/{id}` alors que `status == 'paid'`.
12. **Écriture de message dans une conversation tierce** : `POST /conversations/{convId}/messages/{msgId}` par un utilisateur absent de `participantIds`.

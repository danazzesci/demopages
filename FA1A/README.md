# FA1A superadmin setup

`/FA1A/` is a separate, MFA-protected superadmin area for joining a member to a program and revoking access. Joining creates a unique journey for that member, initializes progress for each published asset, and grants manual program access.

The page asks for a username, password, and authenticator code. Supabase Auth still owns the underlying email/password account. The private `fa1a_admin_logins` table maps the chosen username to that account, and the Edge Function performs the lookup on the server so the email and username mapping are not exposed to browser code.

## Supabase setup

1. In **Supabase Dashboard → Authentication → Users**, create the administrator account using an email you control and a strong password. Mark the email as confirmed. The email remains the account's recovery address; it is not entered on FA1A. Do not place the password in this repository.
2. Link the local repository to the Supabase project and deploy the username lookup function:

   ```sh
   supabase link --project-ref mmxihcwpywptlazzpglg
   supabase functions deploy fa1a-login --no-verify-jwt
   ```

   This login endpoint accepts the password before a user session exists, then performs the password check with Supabase Auth. Its CORS policy allows browser calls from the website's origins, and it returns a generic error for unknown usernames or invalid credentials. CORS is not an access control; the server-side password check and subsequent MFA/superadmin checks provide authentication. The function's service-role key stays in Supabase's server environment; it is never included in site code.
3. Run [`members/product-access-schema.sql`](../members/product-access-schema.sql) in **SQL Editor** to create the program-instance and per-instance asset-progress tables. Then run [`admin-access-schema.sql`](./admin-access-schema.sql) to install the private username mapping and server-side join/access functions. These functions require `aal2`, an active `superadmin` role, an open admin control, and an existing member/program.
4. Enroll an authenticator for the account. Open `/members/`, sign in with this email/password, and follow the authenticator enrollment flow. Complete verification before continuing.
5. In SQL Editor, bootstrap the first superadmin by replacing the example email and username in these statements. Generate a unique username of at least 20 random characters in a password manager. The username adds a layer of uncertainty; the password and authenticator remain the authentication factors.

   ```sql
   insert into public.member_roles (user_id, role, labels)
   select id, 'superadmin', '{}'::text[]
   from auth.users
   where lower(email) = lower('YOUR_ADMIN_EMAIL')
   on conflict (user_id) do update set role = 'superadmin';

   insert into public.member_access (user_id, active)
   select id, true
   from auth.users
   where lower(email) = lower('YOUR_ADMIN_EMAIL')
   on conflict (user_id) do update set active = true;

   insert into public.fa1a_admin_logins (user_id, username)
   select id, 'YOUR_RANDOM_USERNAME'
   from auth.users
   where lower(email) = lower('YOUR_ADMIN_EMAIL')
   on conflict (user_id) do update set username = excluded.username;
   ```

   Use the same email in all three statements and choose a username you can retain safely. The bootstrap is a one-time database-owner operation; after it, use FA1A for ordinary program-access grants and revocations.
6. Visit `/FA1A/`, open **THIS SPACE RESERVED**, and sign in with the username and account password. The page then requires a current six-digit authenticator code. It rejects accounts without active superadmin role and approved access.

## Joining a member to a program

Choose the member and program, optionally set an access start and expiry, then select **Join user to program**. The database creates one program instance for that user/program, initializes one asset-progress row per published asset, and records manual entitlement. The journey begins at **Not started**; the learner uses **Start** and **Complete** on each asset. Use **Revoke access** to disable access. Administrative changes are recorded in `member_admin_audit`.

The account must already exist in Supabase Auth and complete MFA enrollment. This page does not create accounts, send invitations, or connect to Stripe. A manual grant is recorded as `grant_source = 'manual'`; it does not claim a payment was made.

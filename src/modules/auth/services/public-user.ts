/** What a client may see of a user: never hashes or try counts. Email is null for app users. */
export const publicUser = ({ id, name, phone, role, email }: { id: string; name: string; phone: string; role: string; email: string | null }) => ({
  id,
  name,
  phone,
  role,
  email,
})

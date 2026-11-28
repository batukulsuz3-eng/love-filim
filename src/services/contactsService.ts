import {
  clearCachedContactsToken,
  connectGoogleContactsToken,
  getCachedContactsToken,
} from '../lib/firebase';
import type { ContactPerson } from '../types/lovesync';

interface PeopleApiPerson {
  resourceName?: string;
  names?: Array<{ displayName?: string }>;
  emailAddresses?: Array<{ value?: string }>;
  phoneNumbers?: Array<{ value?: string; canonicalForm?: string }>;
  photos?: Array<{ url?: string }>;
}

interface PeopleApiResponse {
  connections?: PeopleApiPerson[];
  error?: { code?: number; message?: string };
}

export async function fetchGoogleContacts(): Promise<ContactPerson[]> {
  let token = getCachedContactsToken();
  if (!token) {
    token = await connectGoogleContactsToken();
  }

  const endpoint =
    'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,phoneNumbers,photos&pageSize=100&sortOrder=FIRST_NAME_ASCENDING';

  let response = await fetch(endpoint, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (response.status === 401) {
    clearCachedContactsToken();
    token = await connectGoogleContactsToken();
    response = await fetch(endpoint, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }

  const data = (await response.json()) as PeopleApiResponse;
  if (!response.ok || data.error) {
    throw new Error(
      data.error?.message ||
        'Google Kişiler listenize şu anda erişilemedi. Lütfen izinleri onaylayıp tekrar deneyin.'
    );
  }

  const connections = data.connections ?? [];
  return connections
    .map((person): ContactPerson | null => {
      const name = person.names?.[0]?.displayName?.trim();
      const email = person.emailAddresses?.[0]?.value?.trim();
      const phone =
        person.phoneNumbers?.[0]?.canonicalForm?.trim() ||
        person.phoneNumbers?.[0]?.value?.trim();
      const photoUrl = person.photos?.[0]?.url;

      if (!name && !email && !phone) return null;
      return {
        resourceName: person.resourceName || `${name}-${email || phone}`,
        name: name || email || phone || 'İsimsiz Kişi',
        email,
        phone,
        photoUrl,
      };
    })
    .filter((p): p is ContactPerson => p !== null);
}

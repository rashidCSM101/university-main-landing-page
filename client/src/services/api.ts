// Centralized API Service for WenClims REST API endpoints

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export async function fetchFromAPI<T>(endpoint: string, options?: RequestInit): Promise<T | null> {
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;

  try {
    const res = await fetch(`${API_BASE_URL}${cleanEndpoint}`, {
      headers: {
        'Content-Type': 'application/json',
      },
      ...options,
    });
    if (!res.ok) {
      throw new Error(`API ${cleanEndpoint} responded with status ${res.status}`);
    }
    return await res.json();
  } catch (error) {
    console.warn(`API call failed for ${cleanEndpoint}:`, error);
    return null;
  }
}

// Media & Publications API
export async function fetchMediaItems(type?: string) {
  const query = type ? `?type=${type}` : '';
  return fetchFromAPI<any[]>(`/media${query}`);
}

export async function fetchMediaItemBySlug(slug: string) {
  return fetchFromAPI<any>(`/media/${slug}`);
}

export async function fetchPublications() {
  return fetchFromAPI<any[]>('/publications');
}

// Team API
export async function fetchTeamMembers(forHome?: boolean) {
  return fetchFromAPI<any[]>(forHome ? '/team?home=true' : '/team');
}

export async function fetchTeamMemberBySlug(slug: string) {
  return fetchFromAPI<any>(`/team/${slug}`);
}

// Projects API
export async function fetchProjects() {
  return fetchFromAPI<any[]>('/projects');
}

export async function fetchProjectBySlug(slug: string) {
  return fetchFromAPI<any>(`/projects/${slug}`);
}

// Tools API
export async function fetchTools() {
  return fetchFromAPI<any[]>('/tools');
}

export interface ContactInquiryPayload {
  name: string;
  email: string;
  subject?: string;
  organization?: string | null;
  phone?: string | null;
  message: string;
}

// Contact Inquiry Submission API
export async function submitContactInquiry(payload: ContactInquiryPayload): Promise<{ message: string }> {
  const res = await fetch(`${API_BASE_URL}/contact`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errMsg =
      (typeof data?.error === 'string' && data.error) ||
      (typeof data?.message === 'string' && data.message) ||
      `Request failed with status ${res.status}. Please try again.`;
    throw new Error(errMsg);
  }

  return data || { message: 'Inquiry received successfully.' };
}

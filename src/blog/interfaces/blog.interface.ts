export interface BlogPost {
  id: number;
  titolo: string;
  slug: string;
  contenuto: string;
  excerpt?: string;
  immagine?: string;
  categoria_blog_id?: number;
  autore_id?: string;
  status: 'draft' | 'published' | 'archived';
  featured: boolean;
  views_count: number;
  likes_count: number;
  comments_count: number;
  published_at?: string;
  created_at: string;
  updated_at: string;
}

export interface BlogCategory {
  id: number;
  nome: string;
  slug: string;
  descrizione?: string;
  posts_count: number;
}

export interface BlogComment {
  id: number;
  post_id: number;
  user_id?: string;
  contenuto: string;
  status: 'pending' | 'approved' | 'spam' | 'deleted';
  created_at: string;
}

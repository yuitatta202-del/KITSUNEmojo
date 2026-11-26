// backend/src/blog/blog.service.ts
import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

// ✅ Tipi definiti qui
export interface BlogPost {
  id: number;
  title: string;
  content: string;
  excerpt?: string;
  slug: string;
  status: 'draft' | 'published' | 'archived';
  categoryId?: number;
  tags?: string[];
  featuredImage?: string;
  viewCount: number;
  created_at: string;
  updated_at: string;
}

export interface BlogCategory {
  id: number;
  nome: string;
  slug: string;
  descrizione?: string;
  created_at: string;
}

export interface BlogComment {
  id: number;
  post_id: number;
  content: string;
  authorName: string;
  authorEmail?: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  updated_at: string;
}

export interface BlogLike {
  id: number;
  post_id: number;
  wallet_address: string;
  created_at: string;
}

export type CreatePostData = Omit<
  BlogPost,
  'id' | 'viewCount' | 'created_at' | 'updated_at'
>;
export type UpdatePostData = Partial<CreatePostData>;

export interface PostsResponse {
  data: BlogPost[];
  total: number;
  page: number;
  limit: number;
}

interface PostFilters {
  status?: 'draft' | 'published' | 'archived';
  category?: string;
  search?: string;
}

@Injectable()
export class BlogService {
  private readonly logger = new Logger(BlogService.name);

  constructor(private readonly supabaseService: SupabaseService) {}

  /**
   * Ottiene tutti i post con paginazione e filtri
   */
  async getPosts(
    page: number = 1,
    limit: number = 10,
    filters?: PostFilters | string,
  ): Promise<PostsResponse> {
    try {
      const offset = (page - 1) * limit;

      // ✅ Gestisci sia string che oggetto filters (backward compatibility)
      const status = typeof filters === 'string' ? filters : filters?.status;
      const category =
        typeof filters === 'object' ? filters?.category : undefined;
      const search = typeof filters === 'object' ? filters?.search : undefined;

      // ✅ Usa as any per evitare il blocco del type inference di Supabase
      let query = (
        this.supabaseService.supabase.from('blog_posts') as any
      ).select('*, blog_categorie(*)', { count: 'exact' });

      // ✅ Filtro status
      if (status) {
        query = query.eq('status', status);
      } else {
        query = query.eq('status', 'published');
      }

      // ✅ Filtro categoria (se supportato)
      if (category) {
        query = query.eq('blog_categorie.slug', category);
      }

      // ✅ Filtro search (se supportato)
      if (search) {
        query = query.or(
          `titolo.ilike.%${search}%,contenuto.ilike.%${search}%`,
        );
      }

      // ✅ Ordina e applica paginazione
      const { data, error, count } = await query
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) {
        this.logger.error('❌ Errore getPosts:', error);
        throw new BadRequestException(`Errore recupero post: ${error.message}`);
      }

      return {
        data: (data as BlogPost[]) || [],
        total: count || 0,
        page,
        limit,
      };
    } catch (error) {
      this.logger.error('❌ Errore getPosts:', error);
      throw error;
    }
  }

  /**
   * Ottiene un singolo post per slug
   */
  async getPostBySlug(slug: string): Promise<BlogPost | null> {
    try {
      if (!slug) {
        throw new BadRequestException('Slug non valido');
      }

      const { data, error } = await (
        this.supabaseService.supabase.from('blog_posts') as any
      )
        .select('*, blog_categorie(*)')
        .eq('slug', slug)
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          return null; // Post non trovato
        }
        this.logger.error('❌ Errore getPostBySlug:', error);
        throw new BadRequestException(`Errore recupero post: ${error.message}`);
      }

      return data as BlogPost;
    } catch (error) {
      this.logger.error('❌ Errore getPostBySlug:', error);
      throw error;
    }
  }

  /**
   * Ottiene un singolo post per ID
   */
  async getPostById(id: number): Promise<BlogPost | null> {
    try {
      if (!id || id <= 0) {
        throw new BadRequestException('ID non valido');
      }

      const { data, error } = await (
        this.supabaseService.supabase.from('blog_posts') as any
      )
        .select('*, blog_categorie(*)')
        .eq('id', id)
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          return null; // Post non trovato
        }
        this.logger.error('❌ Errore getPostById:', error);
        throw new BadRequestException(`Errore recupero post: ${error.message}`);
      }

      return data as BlogPost;
    } catch (error) {
      this.logger.error('❌ Errore getPostById:', error);
      throw error;
    }
  }

  /**
   * Crea un nuovo post
   */
  async createPost(postData: CreatePostData): Promise<BlogPost> {
    try {
      // ✅ Validazione dati
      if (!postData.title || !postData.content || !postData.slug) {
        throw new BadRequestException(
          'Titolo, contenuto e slug sono obbligatori',
        );
      }

      // ✅ Costruisci l'oggetto rispettando lo schema del database (snake_case)
      const cleanData: Record<string, any> = {
        titolo: postData.title,
        contenuto: postData.content,
        slug: postData.slug,
        status: postData.status || 'draft',
        views_count: 0,
        likes_count: 0,
        comments_count: 0,
      };

      // ✅ Aggiungi campi opzionali solo se presenti
      if (postData.excerpt) cleanData.excerpt = postData.excerpt;
      if (postData.categoryId)
        cleanData.categoria_blog_id = postData.categoryId;
      if (postData.tags) cleanData.tags_blog = postData.tags;
      if (postData.featuredImage) cleanData.immagine = postData.featuredImage;

      const { data, error } = await (
        this.supabaseService.supabase.from('blog_posts') as any
      )
        .insert(cleanData)
        .select()
        .single();

      if (error) {
        this.logger.error('❌ Errore createPost:', error);

        if (error.code === '23505') {
          throw new BadRequestException('Slug già utilizzato');
        }
        throw new BadRequestException(
          `Errore creazione post: ${error.message}`,
        );
      }

      if (!data) {
        throw new NotFoundException('Post non creato');
      }

      // ✅ Cast del risultato a BlogPost
      const post = data as BlogPost;

      this.logger.log(`✅ Post creato: ${post.title} (ID: ${post.id})`);
      return post;
    } catch (error) {
      this.logger.error('❌ Errore createPost:', error);
      throw error;
    }
  }

  /**
   * Aggiorna un post esistente
   */
  async updatePost(id: number, postData: UpdatePostData): Promise<BlogPost> {
    try {
      // ✅ Validazione ID
      if (!id || id <= 0) {
        throw new BadRequestException('ID non valido');
      }

      // ✅ Verifica che il post esista
      const existing = await this.getPostById(id);
      if (!existing) {
        throw new NotFoundException(`Post con ID ${id} non trovato`);
      }

      // ✅ Validazione dati
      if (!postData || Object.keys(postData).length === 0) {
        throw new BadRequestException('Nessun dato da aggiornare');
      }

      // ✅ Costruisci i dati per l'update (snake_case per Supabase)
      const updateData: Record<string, any> = {
        updated_at: new Date().toISOString(),
      };

      // ✅ Mappa i campi da camelCase a snake_case
      if (postData.title !== undefined) updateData.titolo = postData.title;
      if (postData.content !== undefined)
        updateData.contenuto = postData.content;
      if (postData.excerpt !== undefined) updateData.excerpt = postData.excerpt;
      if (postData.slug !== undefined) updateData.slug = postData.slug;
      if (postData.status !== undefined) updateData.status = postData.status;
      if (postData.categoryId !== undefined)
        updateData.categoria_blog_id = postData.categoryId;
      if (postData.tags !== undefined) updateData.tags_blog = postData.tags;
      if (postData.featuredImage !== undefined)
        updateData.immagine = postData.featuredImage;

      // ✅ FIX: Rimosso il doppio 'as' che causava l'errore di sintassi
      const { data, error } = await (
        this.supabaseService.supabase.from('blog_posts') as any
      )
        .update(updateData)
        .eq('id', id)
        .select()
        .single();

      if (error) {
        this.logger.error('❌ Errore updatePost:', error);

        if (error.code === '23505') {
          throw new BadRequestException('Slug già utilizzato da un altro post');
        }
        throw new BadRequestException(`Errore aggiornamento: ${error.message}`);
      }

      if (!data) {
        throw new NotFoundException(
          `Post con ID ${id} non trovato dopo l'aggiornamento`,
        );
      }

      // ✅ Cast del risultato a BlogPost
      const post = data as BlogPost;

      this.logger.log(`✅ Post aggiornato: ${post.title} (ID: ${post.id})`);
      return post;
    } catch (error) {
      this.logger.error('❌ Errore updatePost:', error);
      throw error;
    }
  }

  /**
   * Elimina un post
   */
  async deletePost(id: number): Promise<{ success: boolean }> {
    try {
      // ✅ Validazione ID
      if (!id || id <= 0) {
        throw new BadRequestException('ID non valido');
      }

      // ✅ Verifica che il post esista
      const existing = await this.getPostById(id);
      if (!existing) {
        throw new NotFoundException(`Post con ID ${id} non trovato`);
      }

      const { error } = await (
        this.supabaseService.supabase.from('blog_posts') as any
      )
        .delete()
        .eq('id', id);

      if (error) {
        this.logger.error('❌ Errore deletePost:', error);
        throw new BadRequestException(`Errore eliminazione: ${error.message}`);
      }

      this.logger.log(`🗑️ Post eliminato: ${existing.title} (ID: ${id})`);
      return { success: true };
    } catch (error) {
      this.logger.error('❌ Errore deletePost:', error);
      throw error;
    }
  }

  /**
   * Ottiene tutte le categorie
   */
  async getCategories(): Promise<BlogCategory[]> {
    try {
      const { data, error } = await (
        this.supabaseService.supabase.from('blog_categorie') as any
      )
        .select('*')
        .order('nome');

      if (error) {
        this.logger.error('❌ Errore getCategories:', error);
        throw new BadRequestException(
          `Errore recupero categorie: ${error.message}`,
        );
      }

      return (data as BlogCategory[]) || [];
    } catch (error) {
      this.logger.error('❌ Errore getCategories:', error);
      throw error;
    }
  }

  /**
   * Ottiene i commenti di un post
   */
  async getComments(postId: number): Promise<BlogComment[]> {
    try {
      // ✅ Validazione ID
      if (!postId || postId <= 0) {
        throw new BadRequestException('ID post non valido');
      }

      const { data, error } = await (
        this.supabaseService.supabase.from('blog_comments') as any
      )
        .select('*')
        .eq('post_id', postId)
        .eq('status', 'approved')
        .order('created_at', { ascending: true });

      if (error) {
        this.logger.error('❌ Errore getComments:', error);
        throw new BadRequestException(
          `Errore recupero commenti: ${error.message}`,
        );
      }

      return (data as BlogComment[]) || [];
    } catch (error) {
      this.logger.error('❌ Errore getComments:', error);
      throw error;
    }
  }

  /**
   * Crea un nuovo commento
   */
  async createComment(commentData: {
    post_id: number;
    content: string;
    authorName: string;
    authorEmail?: string;
  }): Promise<BlogComment> {
    try {
      // ✅ Validazione
      if (!commentData.post_id || commentData.post_id <= 0) {
        throw new BadRequestException('ID post non valido');
      }
      if (!commentData.content || commentData.content.trim().length < 3) {
        throw new BadRequestException(
          'Il commento deve contenere almeno 3 caratteri',
        );
      }
      if (!commentData.authorName || commentData.authorName.trim().length < 2) {
        throw new BadRequestException(
          'Il nome autore deve contenere almeno 2 caratteri',
        );
      }

      // ✅ Verifica che il post esista
      const post = await this.getPostById(commentData.post_id);
      if (!post) {
        throw new NotFoundException(
          `Post con ID ${commentData.post_id} non trovato`,
        );
      }

      // ✅ Adatta i campi allo schema del DB (nome, email, contenuto)
      const cleanData = {
        post_id: commentData.post_id,
        contenuto: commentData.content.trim(),
        nome: commentData.authorName.trim(),
        email: commentData.authorEmail,
        status: 'pending', // I commenti necessitano di approvazione
      };

      const { data, error } = await (
        this.supabaseService.supabase.from('blog_comments') as any
      )
        .insert(cleanData)
        .select()
        .single();

      if (error) {
        this.logger.error('❌ Errore createComment:', error);
        throw new BadRequestException(
          `Errore creazione commento: ${error.message}`,
        );
      }

      this.logger.log(`✅ Commento creato per post ${commentData.post_id}`);
      return data as BlogComment;
    } catch (error) {
      this.logger.error('❌ Errore createComment:', error);
      throw error;
    }
  }

  /**
   * Aggiunge un like a un post (previene duplicati)
   */
  async likePost(
    postId: number,
    wallet: string,
  ): Promise<{ success: boolean }> {
    try {
      // ✅ Validazione
      if (!postId || postId <= 0) {
        throw new BadRequestException('ID post non valido');
      }
      if (!wallet || wallet.length < 10) {
        throw new BadRequestException('Wallet non valido');
      }

      // ✅ Verifica che il post esista
      const post = await this.getPostById(postId);
      if (!post) {
        throw new NotFoundException(`Post con ID ${postId} non trovato`);
      }

      const { error } = await (
        this.supabaseService.supabase.from('blog_likes') as any
      ).insert({ post_id: postId, wallet_address: wallet });

      if (error) {
        // ✅ Se l'errore è di duplicato, è ok (l'utente ha già messo like)
        if (error.code === '23505') {
          this.logger.log(
            `ℹ️ Like già esistente per wallet ${wallet} sul post ${postId}`,
          );
          return { success: true };
        }
        this.logger.error('❌ Errore likePost:', error);
        throw new BadRequestException(`Errore like: ${error.message}`);
      }

      this.logger.log(`❤️ Like aggiunto: wallet ${wallet} -> post ${postId}`);
      return { success: true };
    } catch (error) {
      this.logger.error('❌ Errore likePost:', error);
      throw error;
    }
  }

  /**
   * Incrementa il contatore di visualizzazioni di un post
   */
  async incrementView(postId: number): Promise<void> {
    try {
      // ✅ Validazione
      if (!postId || postId <= 0) {
        throw new BadRequestException('ID post non valido');
      }

      // ✅ Verifica che il post esista
      const post = await this.getPostById(postId);
      if (!post) {
        throw new NotFoundException(`Post con ID ${postId} non trovato`);
      }

      const { error } = await (this.supabaseService.supabase.rpc as any)(
        'increment_blog_view',
        {
          p_post_id: postId,
        },
      );

      if (error) {
        this.logger.error('❌ Errore incrementView:', error);
        // Non lanciamo errore per non bloccare la visualizzazione
        this.logger.warn('⚠️ Impossibile incrementare le view');
      } else {
        this.logger.log(`👁️ View incrementata per post ${postId}`);
      }
    } catch (error) {
      this.logger.error('❌ Errore incrementView:', error);
      // Non lanciamo errore per non bloccare la visualizzazione
    }
  }
}

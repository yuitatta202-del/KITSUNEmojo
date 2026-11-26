// backend/src/blog/blog.controller.ts
import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  HttpException,
  HttpStatus,
  Logger,
  ParseIntPipe,
} from '@nestjs/common';
import { BlogService } from './blog.service';

// ✅ Tipi per le richieste
interface CreatePostDto {
  title: string;
  content: string;
  excerpt?: string;
  slug: string;
  status?: 'draft' | 'published' | 'archived';
  categoryId?: number;
  tags?: string[];
  featuredImage?: string;
}

interface UpdatePostDto {
  title?: string;
  content?: string;
  excerpt?: string;
  slug?: string;
  status?: 'draft' | 'published' | 'archived';
  categoryId?: number;
  tags?: string[];
  featuredImage?: string;
}

interface CreateCommentDto {
  content: string;
  authorName: string;
  authorEmail?: string;
}

// ✅ Tipo per il post (allineato al service, snake_case per il DB)
interface BlogPost {
  id: number;
  titolo: string;
  contenuto: string;
  slug: string;
  excerpt?: string;
  status: 'draft' | 'published' | 'archived';
  views_count: number;
  categoria_blog_id?: number;
  immagine?: string;
  created_at: string;
  updated_at: string;
  [key: string]: any; // Per proprietà aggiuntive
}

@Controller('blog')
export class BlogController {
  private readonly logger = new Logger(BlogController.name);

  constructor(private readonly blogService: BlogService) {}

  /**
   * GET /blog/posts
   * Ottiene tutti i post con paginazione e filtri
   */
  @Get('posts')
  async getPosts(
    @Query('page', new ParseIntPipe({ optional: true })) page: number = 1,
    @Query('limit', new ParseIntPipe({ optional: true })) limit: number = 10,
    @Query('status') status?: 'draft' | 'published' | 'archived',
    @Query('category') category?: string,
    @Query('search') search?: string,
  ) {
    try {
      this.logger.log(
        `📋 GET /posts - page: ${page}, limit: ${limit}, status: ${status || 'all'}`,
      );

      // ✅ Passa i filtri al service (status, category, search)
      const result = await this.blogService.getPosts(page, limit, {
        status,
        category,
        search,
      });

      const data = result.data || [];
      const total = result.total || 0;
      const resultPage = result.page || page;
      const resultLimit = result.limit || limit;

      return {
        statusCode: HttpStatus.OK,
        data,
        pagination: {
          page: resultPage,
          limit: resultLimit,
          total,
          totalPages: Math.ceil(total / resultLimit),
        },
        filters: {
          status: status || null,
          category: category || null,
          search: search || null,
        },
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      this.logger.error('❌ Errore getPosts:', err);
      throw new HttpException(
        err instanceof Error ? err.message : 'Errore nel recupero dei post',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * GET /blog/posts/:slug
   * Ottiene un singolo post per slug
   */
  @Get('posts/:slug')
  async getPost(@Param('slug') slug: string) {
    try {
      this.logger.log(`🔍 GET /posts/${slug}`);

      const post = (await this.blogService.getPostBySlug(
        slug,
      )) as BlogPost | null;

      if (!post) {
        this.logger.warn(`⚠️ Post non trovato: ${slug}`);
        throw new HttpException('Post non trovato', HttpStatus.NOT_FOUND);
      }

      // ✅ Incrementa le view solo se il post è pubblicato
      if (post.status === 'published') {
        await this.blogService.incrementView(post.id);
      }

      return {
        statusCode: HttpStatus.OK,
        data: post,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      this.logger.error(`❌ Errore GET /posts/${slug}:`, err);

      if (err instanceof HttpException) {
        throw err;
      }

      throw new HttpException(
        'Errore nel recupero del post',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * POST /blog/posts
   * Crea un nuovo post
   */
  @Post('posts')
  async createPost(@Body() body: CreatePostDto) {
    try {
      this.logger.log(`📝 POST /posts - ${body.title}`);

      // ✅ Validazione base
      if (!body.title || !body.content || !body.slug) {
        throw new HttpException(
          'Titolo, contenuto e slug sono obbligatori',
          HttpStatus.BAD_REQUEST,
        );
      }

      // ✅ Assicura che status sia sempre definito
      const postData = {
        ...body,
        status: body.status || 'draft', // Default a 'draft' se non specificato
      };

      const post = await this.blogService.createPost(postData);

      return {
        statusCode: HttpStatus.CREATED,
        message: 'Post creato con successo',
        data: post,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      this.logger.error('❌ Errore createPost:', err);

      if (err instanceof HttpException) {
        throw err;
      }

      throw new HttpException(
        err instanceof Error ? err.message : 'Errore nella creazione del post',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  /**
   * PUT /blog/posts/:id
   * Aggiorna un post esistente
   */
  @Put('posts/:id')
  async updatePost(
    @Param('id', new ParseIntPipe()) id: number,
    @Body() body: UpdatePostDto,
  ) {
    try {
      this.logger.log(`✏️ PUT /posts/${id}`);

      const post = await this.blogService.updatePost(id, body);

      return {
        statusCode: HttpStatus.OK,
        message: 'Post aggiornato con successo',
        data: post,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      this.logger.error(`❌ Errore updatePost ${id}:`, err);

      if (err instanceof HttpException) {
        throw err;
      }

      throw new HttpException(
        err instanceof Error
          ? err.message
          : "Errore nell'aggiornamento del post",
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  /**
   * DELETE /blog/posts/:id
   * Elimina un post
   */
  @Delete('posts/:id')
  async deletePost(@Param('id', new ParseIntPipe()) id: number) {
    try {
      this.logger.log(`🗑️ DELETE /posts/${id}`);

      await this.blogService.deletePost(id);

      return {
        statusCode: HttpStatus.OK,
        message: 'Post eliminato con successo',
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      this.logger.error(`❌ Errore deletePost ${id}:`, err);

      if (err instanceof HttpException) {
        throw err;
      }

      throw new HttpException(
        err instanceof Error
          ? err.message
          : "Errore nell'eliminazione del post",
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * GET /blog/categories
   * Ottiene tutte le categorie
   */
  @Get('categories')
  async getCategories() {
    try {
      this.logger.log('📂 GET /categories');

      const categories = await this.blogService.getCategories();

      return {
        statusCode: HttpStatus.OK,
        data: categories,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      this.logger.error('❌ Errore getCategories:', err);
      throw new HttpException(
        err instanceof Error
          ? err.message
          : 'Errore nel recupero delle categorie',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * GET /blog/posts/:postId/comments
   * Ottiene i commenti di un post
   */
  @Get('posts/:postId/comments')
  async getComments(@Param('postId', new ParseIntPipe()) postId: number) {
    try {
      this.logger.log(`💬 GET /posts/${postId}/comments`);

      const comments = await this.blogService.getComments(postId);

      return {
        statusCode: HttpStatus.OK,
        data: comments,
        count: comments.length,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      this.logger.error(`❌ Errore getComments ${postId}:`, err);

      if (err instanceof HttpException) {
        throw err;
      }

      throw new HttpException(
        err instanceof Error ? err.message : 'Errore nel recupero dei commenti',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * POST /blog/posts/:postId/comments
   * Crea un nuovo commento per un post
   */
  @Post('posts/:postId/comments')
  async createComment(
    @Param('postId', new ParseIntPipe()) postId: number,
    @Body() body: CreateCommentDto,
  ) {
    try {
      this.logger.log(`✍️ POST /posts/${postId}/comments`);

      // ✅ Validazione
      if (!body.content || !body.authorName) {
        throw new HttpException(
          'Contenuto e nome autore sono obbligatori',
          HttpStatus.BAD_REQUEST,
        );
      }

      const comment = await this.blogService.createComment({
        post_id: postId,
        content: body.content,
        authorName: body.authorName,
        authorEmail: body.authorEmail,
      });

      return {
        statusCode: HttpStatus.CREATED,
        message: 'Commento aggiunto con successo',
        data: comment,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      this.logger.error(`❌ Errore createComment ${postId}:`, err);

      if (err instanceof HttpException) {
        throw err;
      }

      throw new HttpException(
        err instanceof Error
          ? err.message
          : 'Errore nella creazione del commento',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  /**
   * POST /blog/posts/:postId/like
   * Aggiunge un like a un post
   */
  @Post('posts/:postId/like')
  async likePost(
    @Param('postId', new ParseIntPipe()) postId: number,
    @Body('wallet') wallet: string,
  ) {
    try {
      this.logger.log(`❤️ POST /posts/${postId}/like - wallet: ${wallet}`);

      // ✅ Validazione
      if (!wallet || wallet.length < 10) {
        throw new HttpException('Wallet non valido', HttpStatus.BAD_REQUEST);
      }

      const result = await this.blogService.likePost(postId, wallet);

      return {
        statusCode: HttpStatus.OK,
        message: 'Like aggiunto con successo',
        data: result,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      this.logger.error(`❌ Errore likePost ${postId}:`, err);

      if (err instanceof HttpException) {
        throw err;
      }

      throw new HttpException(
        err instanceof Error ? err.message : 'Errore nel like del post',
        HttpStatus.BAD_REQUEST,
      );
    }
  }
}
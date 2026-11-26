import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { SupabaseService } from '../supabase/supabase.service';
import type {
  Artista,
  Categoria,
  Tag,
  Parody,
  Character,
  Gruppo,
  Manga,
} from '../supabase/supabase.types';

// ============================================
// ENUM E COSTANTI
// ============================================

const HENTAIFOX_BASE_URL = 'https://hentaifox.com';
const NHENTAI_API_URL = 'https://nhentai.net/api';

const HENTAIFOX_IMAGE_TEMPLATE =
  'https://{server}.hentaifox.com/images/{galleryId}/{page}.jpg';

const NHENTAI_IMAGE_TEMPLATE =
  'https://i.nhentai.net/galleries/{mediaId}/{page}.jpg';

const SERVER_VARIANTS = ['i3', 'i7', 'i1', 'i2', 't', 't3', 'i5', 'i', 'i8'];

const FLARESOLVERR_URL =
  process.env.FLARESOLVERR_URL || 'http://localhost:8191/v1';

const TIMEOUT = 60000;
const MAX_RETRIES = 2;

// ============================================
// INTERFACCE LOCALI
// ============================================

export interface GalleryInfo {
  title: string;
  pages: number;
  images: string[];
  artist?: string;
  category?: string;
  tags?: string[];
  parodies?: string[];
  characters?: string[];
  groups?: string[];
}

export interface ImportResult {
  success: boolean;
  title?: string;
  id?: number;
  error?: string;
  warnings?: string[];
}

export interface BulkImportResult {
  success: boolean;
  processed: number;
  successful: number;
  failed: number;
  details: Array<ImportResult & { url: string }>;
}

// ============================================
// SERVICE PRINCIPALE
// ============================================

@Injectable()
export class ImportService {
  private readonly logger = new Logger(ImportService.name);

  constructor(private readonly supabaseService: SupabaseService) {}

  /**
   * Rileva il tipo di URL e chiama il parser corretto
   */
  private detectSource(url: string): 'hentaifox' | 'nhentai' | null {
    if (url.includes('hentaifox.com')) return 'hentaifox';
    if (url.includes('nhentai.net')) return 'nhentai';
    return null;
  }

  /**
   * Estrae gallery ID dall'URL in base alla fonte
   */
  private extractGalleryId(
    url: string,
  ): { id: string; source: 'hentaifox' | 'nhentai' } | null {
    const source = this.detectSource(url);
    if (!source) return null;

    if (source === 'hentaifox') {
      const match = url.match(/(?:gallery|g)\/(\d+)/i);
      return match ? { id: match[1], source: 'hentaifox' } : null;
    }

    if (source === 'nhentai') {
      const match = url.match(/\/g\/(\d+)/i);
      return match ? { id: match[1], source: 'nhentai' } : null;
    }

    return null;
  }

  // ============================================
  // HENTAIFOX PARSER (con FlareSolverr)
  // ============================================

  private async extractHentaifoxInfo(
    galleryId: string,
  ): Promise<GalleryInfo | null> {
    let attempts = 0;

    while (attempts < MAX_RETRIES) {
      try {
        this.logger.log(
          `🔍 [Hentaifox] Estrazione gallery ${galleryId} (tentativo ${attempts + 1})`,
        );

        const targetUrl = `${HENTAIFOX_BASE_URL}/gallery/${galleryId}/`;

        const { data } = await axios.post<{
          status?: string;
          message?: string;
          solution?: { response?: string; cookies?: unknown[] };
        }>(
          FLARESOLVERR_URL,
          {
            cmd: 'request.get',
            url: targetUrl,
            maxTimeout: TIMEOUT,
            cookies: [],
            returnOnlyCookies: false,
          },
          { timeout: TIMEOUT + 5000 },
        );

        if (data?.status === 'error') {
          throw new Error(`FlareSolverr: ${data.message ?? 'Unknown'}`);
        }

        const html = data?.solution?.response;
        if (!html || html.length < 500) {
          throw new Error('HTML troppo corto');
        }

        const title = this.extractHentaifoxTitle(html, galleryId);
        const pages = this.extractHentaifoxPages(html);
        const artist = this.extractHentaifoxArtist(html);
        const category = this.extractHentaifoxCategory(html);
        const tags = this.extractHentaifoxTags(html);
        const parodies = this.extractHentaifoxParodies(html);
        const characters = this.extractHentaifoxCharacters(html);
        const groups = this.extractHentaifoxGroups(html);
        const images = this.generateHentaifoxImages(galleryId, pages);

        this.logger.log(`✅ [Hentaifox] ${title} (${pages} pagine)`);

        return {
          title,
          pages,
          images,
          artist,
          category,
          tags,
          parodies,
          characters,
          groups,
        };
      } catch (err) {
        const error = err as Error & { code?: string };
        attempts++;

        if (error?.code === 'ECONNREFUSED') {
          this.logger.error(`[Hentaifox] FlareSolverr non raggiungibile`);
        } else {
          this.logger.error(`[Hentaifox] ${error.message}`);
        }

        if (attempts >= MAX_RETRIES) return null;
        await new Promise((r) => setTimeout(r, 2000));
      }
    }

    return null;
  }

  // ============================================
  // NHENTAI PARSER (API diretta, no Cloudflare)
  // ============================================

  private async extractNhentaiInfo(
    galleryId: string,
  ): Promise<GalleryInfo | null> {
    try {
      this.logger.log(`🔍 [Nhentai] Estrazione gallery ${galleryId}`);

      // Usa l'API ufficiale di Nhentai
      const { data } = await axios.get<{
        id: number;
        media_id: string;
        title: { english: string; japanese: string; pretty: string };
        images: { pages: Array<{ t: string; w: number; h: number }> };
        num_pages: number;
        tags: Array<{ type: string; name: string }>;
      }>(`${NHENTAI_API_URL}/gallery/${galleryId}`, {
        timeout: TIMEOUT,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
        },
      });

      if (!data || !data.title) {
        throw new Error('Dati API non validi');
      }

      const title =
        data.title.pretty || data.title.english || `Gallery ${galleryId}`;
      const pages = data.num_pages || data.images.pages.length;
      const mediaId = data.media_id;

      // Genera URL immagini
      const images = this.generateNhentaiImages(
        mediaId,
        pages,
        data.images.pages,
      );

      // Estrai tags per tipo
      const tags = data.tags.filter((t) => t.type === 'tag').map((t) => t.name);
      const artists = data.tags
        .filter((t) => t.type === 'artist')
        .map((t) => t.name);
      const parodies = data.tags
        .filter((t) => t.type === 'parody')
        .map((t) => t.name);
      const characters = data.tags
        .filter((t) => t.type === 'character')
        .map((t) => t.name);
      const categories = data.tags
        .filter((t) => t.type === 'category')
        .map((t) => t.name);
      const groups = data.tags
        .filter((t) => t.type === 'group')
        .map((t) => t.name);

      this.logger.log(`✅ [Nhentai] ${title} (${pages} pagine)`);

      return {
        title,
        pages,
        images,
        artist: artists[0],
        category: categories[0],
        tags: tags.slice(0, 30),
        parodies: parodies.slice(0, 10),
        characters: characters.slice(0, 20),
        groups: groups.slice(0, 10),
      };
    } catch (err) {
      const error = err as Error;
      this.logger.error(
        `[Nhentai] Errore gallery ${galleryId}: ${error.message}`,
      );
      return null;
    }
  }

  // ============================================
  // METODO UNIFICATO
  // ============================================

  async extractGalleryInfo(galleryId: string): Promise<GalleryInfo | null> {
    // Questo metodo è mantenuto per retrocompatibilità
    // Usa importFromUrl per il parsing automatico
    return this.extractHentaifoxInfo(galleryId);
  }

  // ============================================
  // IMPORT PRINCIPALE (AUTO-DETECT)
  // ============================================

  async importFromUrl(url: string): Promise<ImportResult> {
    this.logger.log(`📥 Import da URL: ${url}`);

    try {
      const extracted = this.extractGalleryId(url);
      if (!extracted) {
        return {
          success: false,
          error: 'URL non supportato. Usa Hentaifox o Nhentai.',
        };
      }

      this.logger.log(`📋 Fonte: ${extracted.source}, ID: ${extracted.id}`);

      // Parser in base alla fonte
      let galleryInfo: GalleryInfo | null = null;

      if (extracted.source === 'hentaifox') {
        galleryInfo = await this.extractHentaifoxInfo(extracted.id);
      } else if (extracted.source === 'nhentai') {
        galleryInfo = await this.extractNhentaiInfo(extracted.id);
      }

      if (!galleryInfo) {
        return {
          success: false,
          error: `Impossibile estrarre metadati da ${extracted.source}`,
        };
      }

      // Verifica duplicato
      const existingId = await this.findExistingManga(url);
      if (existingId) {
        return { success: false, error: 'Manga già importato', id: existingId };
      }

      // Inserisci manga
      const mangaId = await this.insertManga(galleryInfo, url);
      if (!mangaId) {
        return { success: false, error: 'Errore inserimento manga' };
      }

      // Importa relazioni
      const warnings: string[] = [];
      await Promise.all([
        this.importTags(mangaId, galleryInfo.tags, warnings),
        this.importParodies(mangaId, galleryInfo.parodies, warnings),
        this.importCharacters(mangaId, galleryInfo.characters, warnings),
        this.importGroups(mangaId, galleryInfo.groups, warnings),
      ]);

      // Importa artista e categoria
      if (galleryInfo.artist) {
        const artistId = await this.findOrCreateArtist(galleryInfo.artist);
        if (artistId) {
          await this.supabaseService.supabase
            .from('manga')
            .update({ artista_id: artistId } as never)
            .eq('id', mangaId);
        }
      }

      if (galleryInfo.category) {
        const catId = await this.findOrCreateCategory(galleryInfo.category);
        if (catId) {
          await this.supabaseService.supabase
            .from('manga')
            .update({ categoria_id: catId } as never)
            .eq('id', mangaId);
        }
      }

      this.logger.log(
        `✅ Manga importato: ${galleryInfo.title} (ID: ${mangaId})`,
      );

      return {
        success: true,
        title: galleryInfo.title,
        id: mangaId,
        warnings: warnings.length > 0 ? warnings : undefined,
      };
    } catch (err) {
      const error = err as Error;
      this.logger.error(`❌ Errore import: ${error.message}`);
      return { success: false, error: error.message };
    }
  }

  // ============================================
  // HENTAIFOX EXTRACTORS
  // ============================================

  private extractHentaifoxTitle(html: string, defaultId: string): string {
    const match = html.match(/<title>(.*?)<\/title>/);
    return match
      ? match[1].replace(' | HentaiFox', '').replace(' - HentaiFox', '').trim()
      : `Gallery ${defaultId}`;
  }

  private extractHentaifoxPages(html: string): number {
    const match = html.match(/(\d+)\s+pages/i) || html.match(/(\d+)\s+images/i);
    return match ? parseInt(match[1], 10) : 10;
  }

  private extractHentaifoxArtist(html: string): string | undefined {
    const match = html.match(/Artist:\s*([^<]+)/i);
    return match ? match[1].trim() : undefined;
  }

  private extractHentaifoxCategory(html: string): string | undefined {
    const match = html.match(/Category:\s*([^<]+)/i);
    return match ? match[1].trim() : undefined;
  }

  private extractHentaifoxTags(html: string): string[] {
    return this.extractItems(
      html,
      /<a[^>]*href="[^"]*\/tag\/[^"]*"[^>]*>([^<]+)<\/a>/gi,
    );
  }

  private extractHentaifoxParodies(html: string): string[] {
    return this.extractItems(
      html,
      /<a[^>]*href="[^"]*\/parody\/[^"]*"[^>]*>([^<]+)<\/a>/gi,
    );
  }

  private extractHentaifoxCharacters(html: string): string[] {
    return this.extractItems(
      html,
      /<a[^>]*href="[^"]*\/character\/[^"]*"[^>]*>([^<]+)<\/a>/gi,
    );
  }

  private extractHentaifoxGroups(html: string): string[] {
    return this.extractItems(
      html,
      /<a[^>]*href="[^"]*\/group\/[^"]*"[^>]*>([^<]+)<\/a>/gi,
    );
  }

  private extractItems(html: string, regex: RegExp): string[] {
    const items: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = regex.exec(html)) !== null) {
      const item = match[1]?.trim();
      if (item && !items.includes(item)) items.push(item);
    }
    return items;
  }

  // ============================================
  // GENERATORI URL IMMAGINI
  // ============================================

  private generateHentaifoxImages(galleryId: string, pages: number): string[] {
    const base = SERVER_VARIANTS[0];
    return Array.from({ length: pages }, (_, i) =>
      HENTAIFOX_IMAGE_TEMPLATE.replace('{server}', base)
        .replace('{galleryId}', galleryId)
        .replace('{page}', (i + 1).toString()),
    );
  }

  private generateNhentaiImages(
    mediaId: string,
    pages: number,
    apiPages?: Array<{ t: string }>,
  ): string[] {
    // Se abbiamo i tipi dalle API, usiamo quelli
    if (apiPages?.length) {
      return apiPages.map(
        (p, i) =>
          `https://i.nhentai.net/galleries/${mediaId}/${i + 1}.${p.t === 'p' ? 'png' : 'jpg'}`,
      );
    }
    // Fallback: assumi jpg
    return Array.from({ length: pages }, (_, i) =>
      NHENTAI_IMAGE_TEMPLATE.replace('{mediaId}', mediaId).replace(
        '{page}',
        (i + 1).toString(),
      ),
    );
  }

  // ============================================
  // FIND OR CREATE ENTITIES
  // ============================================

  async findOrCreateArtist(name: string): Promise<number | null> {
    return this.findOrCreateEntity<Artista>('artisti', name);
  }

  async findOrCreateCategory(name: string): Promise<number | null> {
    return this.findOrCreateEntity<Categoria>('categorie', name);
  }

  async findOrCreateTag(name: string): Promise<number | null> {
    return this.findOrCreateEntity<Tag>('tags', name);
  }

  async findOrCreateParody(name: string): Promise<number | null> {
    return this.findOrCreateEntity<Parody>('parodies', name);
  }

  async findOrCreateCharacter(name: string): Promise<number | null> {
    return this.findOrCreateEntity<Character>('characters', name);
  }

  async findOrCreateGroup(name: string): Promise<number | null> {
    return this.findOrCreateEntity<Gruppo>('gruppi', name);
  }

  private async findOrCreateEntity<T extends { id: number }>(
    table: string,
    name: string,
  ): Promise<number | null> {
    if (!name || name === 'Unknown') return null;

    try {
      const { data: existing } = await this.supabaseService.supabase
        .from(table)
        .select('id')
        .eq('nome', name)
        .maybeSingle();

      if (existing) return (existing as T).id;

      const { data: newItem, error } = await this.supabaseService.supabase
        .from(table)
        .insert({ nome: name } as never)
        .select()
        .single();

      if (error || !newItem) {
        this.logger.error(`Errore creazione ${table}: ${error?.message}`);
        return null;
      }

      return (newItem as T).id;
    } catch (err) {
      this.logger.error(
        `Errore findOrCreateEntity (${table}): ${(err as Error).message}`,
      );
      return null;
    }
  }

  // ============================================
  // INSERT MANGA
  // ============================================

  private async findExistingManga(url: string): Promise<number | null> {
    try {
      const { data } = await this.supabaseService.supabase
        .from('manga')
        .select('id')
        .eq('url_origine', url)
        .maybeSingle();
      return data ? (data as Manga).id : null;
    } catch {
      return null;
    }
  }

  private async insertManga(
    info: GalleryInfo,
    url: string,
  ): Promise<number | null> {
    try {
      const { data: newManga, error } = await this.supabaseService.supabase
        .from('manga')
        .insert({
          titolo: info.title,
          url_origine: url,
          numero_pagine: info.pages,
          pagine: info.images,
          immagine: info.images[0] || null,
          created_at: new Date().toISOString(),
          visible: true,
        } as never)
        .select()
        .single();

      if (error || !newManga) {
        this.logger.error(`Errore inserimento manga: ${error?.message}`);
        return null;
      }

      return (newManga as Manga).id;
    } catch (err) {
      this.logger.error(`Errore inserimento manga: ${(err as Error).message}`);
      return null;
    }
  }

  // ============================================
  // IMPORT RELAZIONI
  // ============================================

  private async importTags(
    mangaId: number,
    tags: string[] = [],
    warnings: string[],
  ): Promise<void> {
    for (const tagName of tags) {
      const tagId = await this.findOrCreateTag(tagName);
      if (tagId) {
        await this.supabaseService.supabase
          .from('manga_tags')
          .insert({ manga_id: mangaId, tag_id: tagId } as never);
      } else {
        warnings.push(`Tag: ${tagName}`);
      }
    }
  }

  private async importParodies(
    mangaId: number,
    parodies: string[] = [],
    warnings: string[],
  ): Promise<void> {
    for (const name of parodies) {
      const id = await this.findOrCreateParody(name);
      if (id) {
        await this.supabaseService.supabase
          .from('manga_parodies')
          .insert({ manga_id: mangaId, parody_id: id } as never);
      } else {
        warnings.push(`Parody: ${name}`);
      }
    }
  }

  private async importCharacters(
    mangaId: number,
    characters: string[] = [],
    warnings: string[],
  ): Promise<void> {
    for (const name of characters) {
      const id = await this.findOrCreateCharacter(name);
      if (id) {
        await this.supabaseService.supabase
          .from('manga_characters')
          .insert({ manga_id: mangaId, character_id: id } as never);
      } else {
        warnings.push(`Character: ${name}`);
      }
    }
  }

  private async importGroups(
    mangaId: number,
    groups: string[] = [],
    warnings: string[],
  ): Promise<void> {
    for (const name of groups) {
      const id = await this.findOrCreateGroup(name);
      if (id) {
        await this.supabaseService.supabase
          .from('manga_gruppi')
          .insert({ manga_id: mangaId, gruppo_id: id } as never);
      } else {
        warnings.push(`Group: ${name}`);
      }
    }
  }
}

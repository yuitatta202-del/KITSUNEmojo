import {
  Controller,
  Post,
  Body,
  Headers,
  Get,
  Param,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import axios from 'axios';
import { ImportService } from './import.service';
import type { ImportResult } from './interfaces/gallery.interface';

// ============================================
// TIPO ESTESO CON URL
// ============================================
type ImportResultWithUrl = ImportResult & { url: string };

// ============================================
// CONTROLLER PRINCIPALE
// ============================================

@Controller()
export class ImportController {
  private readonly logger = new Logger(ImportController.name);

  private readonly adminWallet = (
    process.env.ADMIN_WALLET || '0x2aab3b9458cbb3709c6a131b1d9a7a0eb111efbc'
  ).toLowerCase();

  constructor(private readonly importService: ImportService) {}

  // ============================================
  // METODI PRIVATI
  // ============================================

  private verifyAdmin(wallet: string): void {
    if (!wallet || wallet.toLowerCase() !== this.adminWallet) {
      this.logger.warn(
        `[IMPORT] Tentativo non autorizzato da wallet: ${wallet}`,
      );
      throw new ForbiddenException('Accesso negato: wallet non autorizzato');
    }
  }

  private validateUrl(url: string): void {
    if (!url) {
      throw new HttpException('URL mancante', HttpStatus.BAD_REQUEST);
    }
    try {
      new URL(url);
    } catch {
      throw new HttpException('URL non valido', HttpStatus.BAD_REQUEST);
    }
  }

  // ============================================
  // ENDPOINTS IMPORT
  // ============================================

  /**
   * POST /import/single
   * POST /admin/bulk/ingest
   */
  @Post(['import/single', 'admin/bulk/ingest'])
  async importSingle(
    @Body('url') url: string,
    @Headers('x-wallet') wallet: string,
  ): Promise<ImportResultWithUrl> {
    this.validateUrl(url);
    this.verifyAdmin(wallet);

    this.logger.log(`📥 Import singolo: ${url}`);

    try {
      const timeoutPromise = new Promise<ImportResult>((_, reject) => {
        setTimeout(() => reject(new Error('Timeout dopo 60 secondi')), 60000);
      });

      const importPromise = this.importService.importFromUrl(url);
      const result = await Promise.race([importPromise, timeoutPromise]);

      const resultWithUrl: ImportResultWithUrl = { ...result, url };

      if (result.success) {
        this.logger.log(
          `✅ Import completato: ${result.title || 'Senza titolo'} (ID: ${result.id})`,
        );
      } else {
        this.logger.error(`❌ Import fallito: ${url} - ${result.error}`);
      }

      return resultWithUrl;
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Errore sconosciuto';

      if (errorMessage.includes('Timeout')) {
        this.logger.error(`⏰ Timeout dopo 60s: ${url}`);
        return { success: false, url, error: 'Timeout - riprova più tardi' };
      }

      this.logger.error(`❌ Eccezione import: ${url} - ${errorMessage}`);
      return { success: false, url, error: errorMessage };
    }
  }

  /**
   * POST /import/bulk
   * POST /admin/bulk/ingest-multiple
   */
  @Post(['import/bulk', 'admin/bulk/ingest-multiple'])
  async importBulk(
    @Body('urls') urls: string[],
    @Headers('x-wallet') wallet: string,
  ): Promise<{
    results: ImportResultWithUrl[];
    total: number;
    successful: number;
    failed: number;
  }> {
    if (!urls || !Array.isArray(urls) || urls.length === 0) {
      throw new HttpException('Lista URL mancante', HttpStatus.BAD_REQUEST);
    }

    if (urls.length > 50) {
      throw new HttpException(
        'Troppi URL (massimo 50 per volta)',
        HttpStatus.BAD_REQUEST,
      );
    }

    this.verifyAdmin(wallet);

    this.logger.log(`📥 Import multiplo: ${urls.length} URL`);

    const results: ImportResultWithUrl[] = [];
    let successful = 0;
    let failed = 0;

    for (const url of urls) {
      if (!url) continue;

      try {
        const result = await this.importService.importFromUrl(url);
        const resultWithUrl: ImportResultWithUrl = { ...result, url };
        results.push(resultWithUrl);

        if (result.success) {
          successful++;
          this.logger.log(
            `✅ [${successful + failed}/${urls.length}] ${url} - ${result.title || 'OK'}`,
          );
        } else {
          failed++;
          this.logger.warn(
            `❌ [${successful + failed}/${urls.length}] ${url} - ${result.error}`,
          );
        }
      } catch (err) {
        failed++;
        results.push({
          success: false,
          url,
          error: err instanceof Error ? err.message : 'Errore sconosciuto',
        });
      }

      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    this.logger.log(
      `✅ Bulk completato: ${successful} successi, ${failed} falliti su ${urls.length} totali`,
    );

    return { results, total: urls.length, successful, failed };
  }

  // ============================================
  // ENDPOINT DEBUG
  // ============================================

  /**
   * GET /import/debug/nhentai/:id
   * Debug per testare l'API Nhentai
   */
  @Get('import/debug/nhentai/:id')
  async debugNhentai(@Param('id') id: string) {
    try {
      const { data, status } = await axios.get<{
        title?: { pretty?: string; english?: string };
        num_pages?: number;
        images?: { pages?: unknown[] };
        tags?: unknown[];
      }>(`https://nhentai.net/api/gallery/${id}`, {
        timeout: 10000,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
        },
      });

      return {
        status,
        hasData: !!data,
        title: data?.title?.pretty || data?.title?.english || 'N/A',
        pages: data?.num_pages || data?.images?.pages?.length || 0,
        tagsCount: data?.tags?.length || 0,
      };
    } catch (err) {
      const error = err as Error & {
        response?: { status: number; data: unknown };
      };
      return {
        error: error.message,
        status: error.response?.status,
        data: error.response?.data,
      };
    }
  }
}

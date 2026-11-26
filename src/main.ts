import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { NestExpressApplication } from '@nestjs/platform-express'; // 1. AGGIUNGI QUESTO
import { join } from 'path'; // 2. AGGIUNGI QUESTO
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';

async function bootstrap() {
  // 3. MODIFICA QUESTA RIGA AGGIUNGENDO <NestExpressApplication>
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // 4. AGGIUNGI QUESTA RIGA PER SERVIRE I FILE HTML DELLA CARTELLA PUBLIC
  app.useStaticAssets(join(__dirname, '..', 'public'));

  // Sicurezza e Utility
  app.use(helmet({
    contentSecurityPolicy: false, // Spesso necessario per far caricare script nelle pagine HTML
  }));
  app.use(compression());
  app.use(cookieParser());

  // Abilita CORS
  app.enableCors({
    origin: true,
    credentials: true,
  });

  // Validazione Globale
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // Swagger
  const config = new DocumentBuilder()
    .setTitle('Kitsune Mojo API')
    .setDescription('API per il manga reader con Web3')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api', app, document);

  // Avvio del server
  const port = process.env.PORT || 3000;
  await app.listen(port);
  
  console.log(`🚀 Application is running on: http://localhost:${port}`);
  console.log(`📚 Swagger docs available at: http://localhost:${port}/api`);
}

bootstrap();
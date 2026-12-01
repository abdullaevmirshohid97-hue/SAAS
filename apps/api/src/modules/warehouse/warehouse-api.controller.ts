import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import { WarehouseAccessService } from './warehouse-access';
import { WarehouseAdminService } from './warehouse-admin.service';
import { WarehouseCatalogService } from './warehouse-catalog.service';
import { parseInput } from './warehouse-db';
import { WarehouseDocumentsService } from './warehouse-documents.service';
import { CancelInput } from './warehouse-inputs';
import { WarehouseMediaService } from './warehouse-media';
import { WarehouseMembershipGuard, type WarehouseRequest } from './warehouse-membership.guard';
import { WarehouseMoneyService } from './warehouse-money.service';
import { WarehouseReportsService } from './warehouse-reports.service';

type Q = Record<string, string | undefined>;
const UUID = new ParseUUIDPipe();

// =============================================================================
// CLARY Sklad 2.0 — kompaniya API'si: /api/v1/warehouse/*
// Har amal: a'zolik (guard) → Actor (RBAC) → servis ichida `requirePerm`.
// =============================================================================

@ApiTags('warehouse')
@Controller({ path: 'warehouse', version: '1' })
@UseGuards(WarehouseMembershipGuard)
export class WarehouseApiController {
  constructor(
    private readonly access: WarehouseAccessService,
    private readonly admin: WarehouseAdminService,
    private readonly catalog: WarehouseCatalogService,
    private readonly docs: WarehouseDocumentsService,
    private readonly money: WarehouseMoneyService,
    private readonly reports: WarehouseReportsService,
    private readonly media: WarehouseMediaService,
  ) {}

  private a(req: WarehouseRequest) {
    return this.access.actor(req);
  }

  // --- Kontekst va boshqaruv ------------------------------------------------------
  @Get('context')
  async context(@Req() req: WarehouseRequest) {
    const t = req.warehouse!.tenant;
    return this.admin.context(await this.a(req), { id: t.id, name: t.name, slug: t.slug });
  }

  @Get('permissions')
  permissions() {
    return this.admin.permissionsCatalog();
  }

  @Get('roles')
  async roles(@Req() req: WarehouseRequest) {
    return this.admin.listRoles(await this.a(req));
  }

  @Post('roles')
  async createRole(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.admin.saveRole(await this.a(req), null, body);
  }

  @Patch('roles/:id')
  async updateRole(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.admin.saveRole(await this.a(req), id, body);
  }

  @Delete('roles/:id')
  async deleteRole(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.admin.deleteRole(await this.a(req), id);
  }

  @Get('users')
  async users(@Req() req: WarehouseRequest) {
    return this.admin.listUsers(await this.a(req));
  }

  @Post('users')
  async invite(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.admin.inviteUser(await this.a(req), body);
  }

  @Patch('users/:id')
  async updateUser(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.admin.updateUser(await this.a(req), id, body);
  }

  @Get('devices')
  async devices(@Req() req: WarehouseRequest) {
    return this.admin.listDevices(await this.a(req));
  }

  @Post('devices/register')
  async registerDevice(@Req() req: WarehouseRequest, @Body() body: unknown) {
    const ua = req.headers['user-agent'];
    return this.admin.registerDevice(await this.a(req), body, typeof ua === 'string' ? ua : null);
  }

  @Patch('devices/:id')
  async updateDevice(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.admin.updateDevice(await this.a(req), id, body);
  }

  @Delete('devices/:id')
  async deleteDevice(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.admin.deleteDevice(await this.a(req), id);
  }

  @Get('settings')
  async settings(@Req() req: WarehouseRequest) {
    return this.admin.getSettings(await this.a(req));
  }

  @Patch('settings')
  async patchSettings(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.admin.patchSettings(await this.a(req), body);
  }

  @Post('settings/close-period')
  async closePeriod(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.admin.closePeriod(await this.a(req), body);
  }

  @Post('settings/telegram-test')
  async telegramTest(@Req() req: WarehouseRequest) {
    return this.reports.telegramTest(await this.a(req));
  }

  @Get('audit')
  async audit(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.admin.audit(await this.a(req), q);
  }

  // --- Katalog --------------------------------------------------------------------
  @Get('products')
  async products(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.catalog.listProducts(await this.a(req), q);
  }

  @Get('products/lookup')
  async lookup(
    @Req() req: WarehouseRequest,
    @Query('code') code: string,
    @Query('warehouse_id') wh?: string,
  ) {
    const w = wh && /^[0-9a-f-]{36}$/i.test(wh) ? wh : undefined;
    return this.catalog.lookup(await this.a(req), code ?? '', w);
  }

  @Get('products/similar')
  async similar(@Req() req: WarehouseRequest, @Query('name') name: string) {
    return this.catalog.similar(await this.a(req), (name ?? '').slice(0, 200));
  }

  @Post('products/import')
  async importProducts(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.catalog.importProducts(await this.a(req), body);
  }

  @Get('products/:id')
  async product(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.catalog.getProduct(await this.a(req), id);
  }

  @Post('products')
  async createProduct(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.catalog.createProduct(await this.a(req), body);
  }

  @Patch('products/:id')
  async updateProduct(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.catalog.updateProduct(await this.a(req), id, body);
  }

  @Post('products/:id/barcode')
  async genBarcode(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.catalog.generateBarcode(await this.a(req), id);
  }

  @Put('products/:id/location')
  async setProductLocation(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.catalog.setProductLocation(await this.a(req), id, body);
  }

  // --- Mahsulot suratlari ---------------------------------------------------------
  @Get('products/:id/images')
  async productImages(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.media.listProductImages(await this.a(req), id);
  }

  @Post('products/:id/images')
  async addProductImage(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.media.addProductImage(await this.a(req), id, body);
  }

  @Post('products/:id/images/:mediaId/primary')
  async primaryProductImage(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Param('mediaId', UUID) mediaId: string,
  ) {
    return this.media.setPrimaryImage(await this.a(req), id, mediaId);
  }

  @Delete('products/:id/images/:mediaId')
  async removeProductImage(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Param('mediaId', UUID) mediaId: string,
  ) {
    return this.media.removeProductImage(await this.a(req), id, mediaId);
  }

  @Get('categories')
  async categories(@Req() req: WarehouseRequest) {
    return this.catalog.listCategories(await this.a(req));
  }

  @Post('categories')
  async createCategory(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.catalog.saveCategory(await this.a(req), null, body);
  }

  @Patch('categories/:id')
  async updateCategory(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.catalog.saveCategory(await this.a(req), id, body);
  }

  @Get('warehouses')
  async warehouses(@Req() req: WarehouseRequest) {
    return this.catalog.listWarehouses(await this.a(req));
  }

  @Post('warehouses')
  async createWarehouse(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.catalog.createWarehouse(await this.a(req), body);
  }

  @Patch('warehouses/:id')
  async updateWarehouse(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.catalog.updateWarehouse(await this.a(req), id, body);
  }

  // Joylar (polka/yacheyka): A1, A2 … — mahsulot qaysi polkada turgani.
  @Get('warehouses/:id/locations')
  async locations(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.catalog.listLocations(await this.a(req), id);
  }

  @Post('warehouses/:id/locations')
  async createLocations(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.catalog.createLocations(await this.a(req), id, body);
  }

  @Patch('locations/:id')
  async updateLocation(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.catalog.updateLocation(await this.a(req), id, body);
  }

  // --- Hujjatlar --------------------------------------------------------------------
  @Get('documents')
  async documents(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.docs.list(await this.a(req), q);
  }

  @Get('documents/:id')
  async document(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.docs.get(await this.a(req), id);
  }

  @Post('documents')
  async createDocument(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.docs.create(await this.a(req), body);
  }

  @Put('documents/:id')
  async updateDocument(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.docs.update(await this.a(req), id, body);
  }

  @Delete('documents/:id')
  async deleteDocument(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.docs.remove(await this.a(req), id);
  }

  @Post('documents/:id/post')
  async postDocument(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: { receive_now?: boolean } | undefined,
  ) {
    return this.docs.post(await this.a(req), id, { receiveNow: body?.receive_now !== false });
  }

  @Post('documents/:id/receive')
  async receive(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.docs.receive(await this.a(req), id);
  }

  @Post('documents/:id/reserve')
  async reserve(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.docs.reserve(await this.a(req), id);
  }

  @Post('documents/:id/unreserve')
  async unreserve(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.docs.unreserve(await this.a(req), id);
  }

  @Post('documents/:id/cancel')
  async cancel(@Req() req: WarehouseRequest, @Param('id', UUID) id: string, @Body() body: unknown) {
    const v = parseInput(CancelInput, body);
    return this.docs.cancel(await this.a(req), id, v.reason);
  }

  @Post('documents/:id/attachments')
  async addAttachment(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.media.addDocumentAttachment(await this.a(req), id, body);
  }

  @Delete('documents/:id/attachments/:mediaId')
  async removeAttachment(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Param('mediaId', UUID) mediaId: string,
  ) {
    return this.media.removeDocumentAttachment(await this.a(req), id, mediaId);
  }

  // --- Qoldiq, hisobotlar, aqlli qatlam --------------------------------------------------
  @Get('stock')
  async stock(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.reports.stock(await this.a(req), q);
  }

  @Get('stock/card')
  async stockCard(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.reports.stockCard(await this.a(req), q);
  }

  @Get('dashboard')
  async dashboard(@Req() req: WarehouseRequest) {
    return this.reports.dashboard(await this.a(req));
  }

  @Get('reports/sales')
  async salesReport(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.reports.sales(await this.a(req), q);
  }

  @Get('reports/turnover')
  async turnover(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.reports.turnover(await this.a(req), q);
  }

  @Get('reports/cash')
  async cashReport(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.reports.cash(await this.a(req), q);
  }

  @Get('reports/debts')
  async debts(@Req() req: WarehouseRequest, @Query('type') type?: string) {
    return this.money.debts(await this.a(req), type === 'supplier' ? 'supplier' : 'customer');
  }

  @Get('smart/reorder')
  async reorder(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.reports.reorder(await this.a(req), q);
  }

  @Post('smart/reorder/draft')
  async reorderDraft(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.reports.reorderDraft(await this.a(req), body);
  }

  @Get('smart/abc')
  async abc(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.reports.abcXyz(await this.a(req), q);
  }

  @Get('smart/expiring')
  async expiring(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.reports.expiring(await this.a(req), q);
  }

  @Get('smart/dead')
  async dead(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.reports.deadStock(await this.a(req), q);
  }

  @Get('smart/anomalies')
  async anomalies(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.reports.anomalies(await this.a(req), q);
  }

  @Get('smart/digest')
  async digest(@Req() req: WarehouseRequest) {
    return this.reports.digest(await this.a(req));
  }

  // --- Kontragentlar -------------------------------------------------------------------
  @Get('customers')
  async customers(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.money.listParties(await this.a(req), 'customer', q);
  }

  @Post('customers')
  async createCustomer(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.money.saveParty(await this.a(req), 'customer', null, body);
  }

  @Patch('customers/:id')
  async updateCustomer(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.money.saveParty(await this.a(req), 'customer', id, body);
  }

  @Get('customers/:id/statement')
  async customerStatement(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Query() q: Q,
  ) {
    return this.money.statement(await this.a(req), 'customer', id, q);
  }

  @Get('suppliers')
  async suppliers(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.money.listParties(await this.a(req), 'supplier', q);
  }

  @Post('suppliers')
  async createSupplier(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.money.saveParty(await this.a(req), 'supplier', null, body);
  }

  @Patch('suppliers/:id')
  async updateSupplier(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.money.saveParty(await this.a(req), 'supplier', id, body);
  }

  @Get('suppliers/:id/statement')
  async supplierStatement(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Query() q: Q,
  ) {
    return this.money.statement(await this.a(req), 'supplier', id, q);
  }

  // Shartnoma nusxalari (rasm/PDF) va boshqa hujjatlar.
  @Get('suppliers/:id/files')
  async supplierFiles(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.media.listSupplierFiles(await this.a(req), id);
  }

  @Post('suppliers/:id/files')
  async addSupplierFile(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.media.addSupplierFile(await this.a(req), id, body);
  }

  @Delete('suppliers/:id/files/:mediaId')
  async removeSupplierFile(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Param('mediaId', UUID) mediaId: string,
  ) {
    return this.media.removeSupplierFile(await this.a(req), id, mediaId);
  }

  // --- Kassa, to'lovlar, smena -------------------------------------------------------------
  @Get('cash/accounts')
  async accounts(@Req() req: WarehouseRequest) {
    return this.money.listAccounts(await this.a(req));
  }

  @Post('cash/accounts')
  async createAccount(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.money.saveAccount(await this.a(req), null, body);
  }

  @Patch('cash/accounts/:id')
  async updateAccount(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.money.saveAccount(await this.a(req), id, body);
  }

  @Get('payments')
  async payments(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.money.listPayments(await this.a(req), q);
  }

  @Post('payments')
  async createPayment(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.money.createPayment(await this.a(req), body);
  }

  @Post('payments/transfer')
  async transfer(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.money.transfer(await this.a(req), body);
  }

  @Post('payments/:id/cancel')
  async cancelPayment(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    const v = parseInput(CancelInput, body);
    return this.money.cancelPayment(await this.a(req), id, v.reason);
  }

  @Get('shifts')
  async shifts(@Req() req: WarehouseRequest, @Query() q: Q) {
    return this.money.listShifts(await this.a(req), q);
  }

  @Get('shifts/current')
  async currentShift(@Req() req: WarehouseRequest) {
    return { shift: await this.money.currentShift(await this.a(req)) };
  }

  @Post('shifts/open')
  async openShift(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.money.openShift(await this.a(req), body);
  }

  @Get('shifts/:id')
  async shift(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.money.shiftReport(await this.a(req), id);
  }

  @Post('shifts/:id/close')
  async closeShift(
    @Req() req: WarehouseRequest,
    @Param('id', UUID) id: string,
    @Body() body: unknown,
  ) {
    return this.money.closeShift(await this.a(req), id, body);
  }

  // --- POS ---------------------------------------------------------------------------------
  @Post('pos/checkout')
  async checkout(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.money.checkout(await this.a(req), body);
  }

  @Post('pos/returns')
  async posReturn(@Req() req: WarehouseRequest, @Body() body: unknown) {
    return this.money.returnSale(await this.a(req), body);
  }

  @Get('pos/find')
  async findSale(@Req() req: WarehouseRequest, @Query('code') code: string) {
    return this.money.findSale(await this.a(req), (code ?? '').slice(0, 80));
  }

  @Get('pos/receipt/:id')
  async receipt(@Req() req: WarehouseRequest, @Param('id', UUID) id: string) {
    return this.money.receipt(await this.a(req), id);
  }
}

import {
  Client,
  GuildMember,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  Events,
  MessageFlags,
  type ButtonInteraction,
  type ModalSubmitInteraction,
  type ChatInputCommandInteraction,
  type ChannelSelectMenuInteraction,
  PermissionFlagsBits,
  EmbedBuilder,
  Colors,
} from "discord.js";
import { logger } from "../lib/logger";
import { addUser, removeUser, addRole, removeRole, getWhitelist, isAllowed } from "./whitelist";
import { registerLogEvents } from "./logsHandler";
import { handleLogsOrbitaCommand, handleLogsCfgButton, handleLogsCfgModal } from "./commands/logsOrbita";
import { handleOrbitaCommand } from "./commands/orbita";
import { handleEstatisticasCommand, handleEstatisticasButton } from "./commands/estatisticas";
import { handleTicketCommand, handleTicketButton, handleTicketModal } from "./commands/ticket";
import { handleEmbedCommand, handleEmbedButton, handleEmbedModal, handleEmbedChannelSelect, initEmbedBuilder } from "./commands/embedBuilder";
import { handleTextoCommand, handleTextoButton, handleTextoModal, handleTextoChannelSelect, initTextoBuilder } from "./commands/textoBuilder";
import { handleEditarCommand, handleEditarButton, handleEditarModal, initEditar } from "./commands/editar";

const BOT_COLOR = 0x5865f2;

const SLASH_COMMANDS = [
  new SlashCommandBuilder()
    .setName("moderar")
    .setDescription("Abre o painel de moderação em massa"),
  new SlashCommandBuilder()
    .setName("wlbot")
    .setDescription("Gerencia a whitelist do Órbita Bot (apenas Admins)"),
  new SlashCommandBuilder()
    .setName("logs")
    .setDescription("Configura os canais de logs do servidor (apenas Admins)"),
  new SlashCommandBuilder()
    .setName("kosmika")
    .setDescription("Exibe todos os comandos disponíveis do Kosmika Bot"),
  new SlashCommandBuilder()
    .setName("membros")
    .setDescription("Exibe estatísticas completas de todos os membros do servidor"),
  new SlashCommandBuilder()
    .setName("ticket")
    .setDescription("Abre o painel de atendimento e suporte ao membro"),
  new SlashCommandBuilder()
    .setName("embed")
    .setDescription("Cria e envia um embed personalizado com pré-visualização em tempo real"),
  new SlashCommandBuilder()
    .setName("texto")
    .setDescription("Cria e envia uma mensagem de texto com pré-visualização em tempo real"),
  new SlashCommandBuilder()
    .setName("editar")
    .setDescription("Edita uma mensagem enviada pelo bot (embed ou texto)")
    .addStringOption((opt) =>
      opt.setName("id_mensagem").setDescription("ID da mensagem a editar").setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName("id_canal").setDescription("ID do canal (opcional — o bot busca em todos os canais automaticamente)").setRequired(false)
    ),
].map((cmd) => cmd.toJSON());

function parseIds(raw: string): string[] {
  return raw
    .split(/[\n,\s]+/)
    .map((s) => s.trim())
    .filter((s) => /^\d{17,20}$/.test(s));
}

function makeModerationEmbed(title: string, desc: string, success = true) {
  return new EmbedBuilder()
    .setColor(success ? BOT_COLOR : Colors.Red)
    .setTitle(title)
    .setDescription(desc)
    .setTimestamp();
}

async function enforceAccess(interaction: ChatInputCommandInteraction): Promise<boolean> {
  const guild = interaction.guild;
  if (!guild) return false;

  let isAdmin = false;
  let roleIds: string[] = [];

  if (interaction.member instanceof GuildMember) {
    isAdmin = interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    roleIds = interaction.member.roles.cache.map((r) => r.id);
  } else if (interaction.member) {
    const perms = BigInt(interaction.member.permissions as string);
    isAdmin = (perms & BigInt(PermissionFlagsBits.Administrator)) === BigInt(PermissionFlagsBits.Administrator);
    roleIds = interaction.member.roles as string[];
  }

  if (isAdmin || isAllowed(guild.id, interaction.user.id, roleIds)) return true;
  await interaction.reply({
    embeds: [
      new EmbedBuilder()
        .setColor(Colors.Red)
        .setTitle("❌ Acesso negado")
        .setDescription(
          "Você não tem permissão para usar os comandos do **Kosmika Bot**.\n" +
          "Peça a um administrador para te adicionar à whitelist com `/wlbot`."
        ),
    ],
    flags: MessageFlags.Ephemeral,
  });
  return false;
}

export function startBot(): void {
  const token = process.env["DISCORD_TOKEN"];
  if (!token) {
    logger.warn("DISCORD_TOKEN not set — bot will not start");
    return;
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildModeration,
    ],
    partials: [
      Partials.Message,
      Partials.Channel,
      Partials.GuildMember,
      Partials.User,
    ],
  });

  client.on(Events.Error, (err) => {
    logger.error({ err }, "Discord client error");
  });

  client.once(Events.ClientReady, async (c) => {
    logger.info({ tag: c.user.tag }, "Discord bot ready");
    c.user.setActivity("/kosmika | Kosmika Bot");
    registerLogEvents(client);
    initEmbedBuilder(client);
    initTextoBuilder(client);
    initEditar(client);

    try {
      const rest = new REST().setToken(token);
      await rest.put(Routes.applicationCommands(c.user.id), { body: SLASH_COMMANDS });
      logger.info("Slash commands registered successfully");
    } catch (err) {
      logger.error({ err }, "Failed to register slash commands");
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      if (interaction.isChatInputCommand()) {
        const cmd = interaction as ChatInputCommandInteraction;
        const allowed = await enforceAccess(cmd);
        if (!allowed) return;
        switch (cmd.commandName) {
          case "moderar":      await handleModerarCommand(cmd); break;
          case "wlbot":     await handleWlOrbitaCommand(cmd); break;
          case "logs":  await handleLogsOrbitaCommand(cmd); break;
          case "kosmika":      await handleOrbitaCommand(cmd); break;
          case "membros": await handleEstatisticasCommand(cmd); break;
          case "ticket":       await handleTicketCommand(cmd); break;
          case "embed":        await handleEmbedCommand(cmd); break;
          case "texto":        await handleTextoCommand(cmd); break;
          case "editar":       await handleEditarCommand(cmd); break;
        }
      } else if (interaction.isButton()) {
        const btn = interaction as ButtonInteraction;
        if (btn.customId.startsWith("log_cfg_")) {
          await handleLogsCfgButton(btn);
        } else if (btn.customId.startsWith("estat_")) {
          await handleEstatisticasButton(btn);
        } else if (btn.customId.startsWith("ticket_")) {
          await handleTicketButton(btn);
        } else if (btn.customId.startsWith("emb_")) {
          await handleEmbedButton(btn);
        } else if (btn.customId.startsWith("txt_")) {
          await handleTextoButton(btn);
        } else if (btn.customId.startsWith("edit_")) {
          await handleEditarButton(btn);
        } else {
          await handleButton(btn);
        }
      } else if (interaction.isChannelSelectMenu()) {
        const sel = interaction as ChannelSelectMenuInteraction;
        if (sel.customId === "emb_select_channel") {
          await handleEmbedChannelSelect(sel);
        } else if (sel.customId === "txt_select_channel") {
          await handleTextoChannelSelect(sel);
        }
      } else if (interaction.isModalSubmit()) {
        const modal = interaction as ModalSubmitInteraction;
        if (modal.customId.startsWith("modal_log_cfg_")) {
          await handleLogsCfgModal(modal, client);
        } else if (modal.customId.startsWith("ticket_modal_")) {
          await handleTicketModal(modal);
        } else if (modal.customId.startsWith("modal_emb_")) {
          await handleEmbedModal(modal);
        } else if (modal.customId.startsWith("modal_txt_")) {
          await handleTextoModal(modal);
        } else if (modal.customId.startsWith("modal_edit_")) {
          await handleEditarModal(modal);
        } else {
          await handleModal(modal);
        }
      }
    } catch (err: unknown) {
      const code = (err as { code?: number })?.code;
      if (code === 40060 || code === 10062) return;

      logger.error({ err }, "Error handling interaction");
      try {
        const reply = { content: "❌ Ocorreu um erro interno. Tente novamente.", ephemeral: true };
        const i = interaction as ButtonInteraction;
        if (i.deferred || i.replied) await i.editReply({ content: reply.content });
        else await i.reply(reply);
      } catch { /* ignore */ }
    }
  });

  client.login(token).catch((err) => {
    logger.error({ err }, "Failed to login to Discord");
  });
}

// ─── /moderar ─────────────────────────────────────────────────────────────────

async function handleModerarCommand(interaction: ChatInputCommandInteraction) {
  const guild = interaction.guild;
  if (!guild) return;

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("ban").setLabel("Banir").setEmoji("🔨").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("kick").setLabel("Expulsar").setEmoji("👢").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("timeout").setLabel("Castigo").setEmoji("⏰").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("untimeout").setLabel("Rem. Castigo").setEmoji("✅").setStyle(ButtonStyle.Success),
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("addrole").setLabel("Add Cargo").setEmoji("➕").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("removerole").setLabel("Rem. Cargo").setEmoji("➖").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("nickname").setLabel("Apelido").setEmoji("✏️").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("movechannel").setLabel("Mover Canal").setEmoji("🔄").setStyle(ButtonStyle.Secondary),
  );

  const embed = new EmbedBuilder()
    .setColor(BOT_COLOR)
    .setTitle("🛡️ Órbita Bot — Moderação em Massa")
    .setDescription(
      "Clique em um botão abaixo para executar uma ação em massa.\n" +
      "Você poderá inserir múltiplos IDs de usuários de uma vez.\n\u200b"
    )
    .addFields(
      { name: "🔨 Banir", value: "Bane usuários permanentemente do servidor.", inline: true },
      { name: "👢 Expulsar", value: "Expulsa usuários (podem entrar novamente).", inline: true },
      { name: "⏰ Castigo", value: "Silencia usuários por um tempo definido.", inline: true },
      { name: "✅ Rem. Castigo", value: "Remove o silêncio de usuários castigados.", inline: true },
      { name: "➕ Add Cargo", value: "Adiciona um ou mais cargos em massa.", inline: true },
      { name: "➖ Rem. Cargo", value: "Remove um ou mais cargos em massa.", inline: true },
      { name: "✏️ Apelido", value: "Altera ou remove apelidos em massa.", inline: true },
      { name: "🔄 Mover Canal", value: "Move membros para outro canal de voz.", inline: true },
    )
    .setFooter({ text: "Órbita Bot — Moderação em Massa" })
    .setTimestamp();

  await interaction.reply({ embeds: [embed], components: [row1, row2] });
}

// ─── /wlorbita ─────────────────────────────────────────────────────────────────

async function handleWlOrbitaCommand(interaction: ChatInputCommandInteraction) {
  const guild = interaction.guild;
  if (!guild) return;

  const member = await guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member || !member.permissions.has(PermissionFlagsBits.Administrator)) {
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(Colors.Red)
          .setTitle("❌ Acesso negado")
          .setDescription("Apenas **Administradores** podem gerenciar a whitelist."),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const { users, roles } = getWhitelist(guild.id);

  const userList = users.length > 0
    ? users.map((id) => `<@${id}> — \`${id}\``).join("\n")
    : "_Nenhum usuário na whitelist_";

  const roleList = roles.length > 0
    ? roles.map((id) => `<@&${id}> — \`${id}\``).join("\n")
    : "_Nenhum cargo na whitelist_";

  const embed = new EmbedBuilder()
    .setColor(BOT_COLOR)
    .setTitle("⚙️ Whitelist — Órbita Bot")
    .setDescription("Usuários e cargos com permissão para usar os comandos do bot.")
    .addFields(
      { name: `👤 Usuários (${users.length})`, value: userList },
      { name: `🎭 Cargos (${roles.length})`, value: roleList },
    )
    .setFooter({ text: "Administradores sempre têm acesso, independente da whitelist." })
    .setTimestamp();

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("wl_add_user").setLabel("Add Usuário").setEmoji("➕").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("wl_rem_user").setLabel("Rem. Usuário").setEmoji("➖").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("wl_add_role").setLabel("Add Cargo").setEmoji("➕").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("wl_rem_role").setLabel("Rem. Cargo").setEmoji("➖").setStyle(ButtonStyle.Secondary),
  );

  await interaction.reply({ embeds: [embed], components: [row] });
}

// ─── Button handler ────────────────────────────────────────────────────────────

async function handleButton(interaction: ButtonInteraction) {
  const id = interaction.customId;

  if (id.startsWith("wl_")) {
    const guild = interaction.guild;
    if (!guild) { await interaction.reply({ content: "❌ Apenas em servidores.", ephemeral: true }); return; }
    const member = await guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member || !member.permissions.has(PermissionFlagsBits.Administrator)) {
      await interaction.reply({ content: "❌ Apenas **Administradores** podem gerenciar a whitelist.", ephemeral: true });
      return;
    }

    const modalMap: Record<string, [string, string, string]> = {
      wl_add_user: ["modal_wl_add_user", "➕ Add Usuário na Whitelist", "ID do usuário a adicionar"],
      wl_rem_user: ["modal_wl_rem_user", "➖ Rem. Usuário da Whitelist", "ID do usuário a remover"],
      wl_add_role: ["modal_wl_add_role", "➕ Add Cargo na Whitelist", "ID do cargo a adicionar"],
      wl_rem_role: ["modal_wl_rem_role", "➖ Rem. Cargo da Whitelist", "ID do cargo a remover"],
    };

    const [modalId, modalTitle, inputLabel] = modalMap[id] ?? [];
    if (!modalId) return;
    const modal = buildModal(modalId, modalTitle, [
      textInput("target_id", inputLabel, true, TextInputStyle.Short, "ID (17-20 dígitos)"),
    ]);
    await interaction.showModal(modal);
    return;
  }

  const guild = interaction.guild;
  if (!guild) { await interaction.reply({ content: "❌ Apenas em servidores.", ephemeral: true }); return; }
  const member = await guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member) { await interaction.reply({ content: "❌ Membro não encontrado.", ephemeral: true }); return; }

  const isAdmin = member.permissions.has(PermissionFlagsBits.Administrator);
  const roleIds = member.roles.cache.map((r) => r.id);
  if (!isAdmin && !isAllowed(guild.id, interaction.user.id, roleIds)) {
    await interaction.reply({ content: "❌ Você não tem permissão. Peça para um admin te adicionar com `/wlorbita`.", ephemeral: true });
    return;
  }

  const modals: Record<string, ModalBuilder> = {
    ban: buildModal("modal_ban", "🔨 Banir Usuários", [
      textInput("ids", "IDs dos usuários", true, TextInputStyle.Paragraph, "123456789\n987654321"),
      textInput("reason", "Motivo (opcional)", false, TextInputStyle.Short, "Motivo do ban"),
    ]),
    kick: buildModal("modal_kick", "👢 Expulsar Usuários", [
      textInput("ids", "IDs dos usuários", true, TextInputStyle.Paragraph, "123456789\n987654321"),
      textInput("reason", "Motivo (opcional)", false, TextInputStyle.Short, "Motivo da expulsão"),
    ]),
    timeout: buildModal("modal_timeout", "⏰ Aplicar Castigo", [
      textInput("ids", "IDs dos usuários", true, TextInputStyle.Paragraph, "123456789\n987654321"),
      textInput("duration", "Duração em minutos (ex: 10)", true, TextInputStyle.Short, "10"),
      textInput("reason", "Motivo (opcional)", false, TextInputStyle.Short, "Motivo do castigo"),
    ]),
    untimeout: buildModal("modal_untimeout", "✅ Remover Castigo", [
      textInput("ids", "IDs dos usuários", true, TextInputStyle.Paragraph, "123456789\n987654321"),
    ]),
    addrole: buildModal("modal_addrole", "➕ Adicionar Cargo(s)", [
      textInput("ids", "IDs dos usuários", true, TextInputStyle.Paragraph, "123456789\n987654321"),
      textInput("roles", "IDs dos cargos (vírgula ou linha)", true, TextInputStyle.Paragraph, "111111111, 222222222"),
    ]),
    removerole: buildModal("modal_removerole", "➖ Remover Cargo(s)", [
      textInput("ids", "IDs dos usuários", true, TextInputStyle.Paragraph, "123456789\n987654321"),
      textInput("roles", "IDs dos cargos (vírgula ou linha)", true, TextInputStyle.Paragraph, "111111111, 222222222"),
    ]),
    nickname: buildModal("modal_nickname", "✏️ Alterar Apelido", [
      textInput("ids", "IDs dos usuários", true, TextInputStyle.Paragraph, "123456789\n987654321"),
      textInput("nick", "Novo apelido (vazio = remover)", false, TextInputStyle.Short, "Novo apelido"),
    ]),
    movechannel: buildModal("modal_movechannel", "🔄 Mover para Canal de Voz", [
      textInput("ids", "IDs dos usuários", true, TextInputStyle.Paragraph, "123456789\n987654321"),
      textInput("channel", "ID do Canal de Voz", true, TextInputStyle.Short, "ID do canal"),
    ]),
  };

  const modal = modals[id];
  if (modal) await interaction.showModal(modal);
}

// ─── Modal handler ─────────────────────────────────────────────────────────────

async function handleModal(interaction: ModalSubmitInteraction) {
  const id = interaction.customId;

  if (id.startsWith("modal_wl_")) {
    try { await interaction.deferReply({ flags: MessageFlags.Ephemeral }); }
    catch (e: unknown) { const c = (e as { code?: number })?.code; if (c === 40060 || c === 10062) return; throw e; }
    const guild = interaction.guild;
    if (!guild) { await interaction.editReply("❌ Apenas em servidores."); return; }

    const targetId = interaction.fields.getTextInputValue("target_id").trim();
    if (!/^\d{17,20}$/.test(targetId)) {
      await interaction.editReply("❌ ID inválido. Use um ID numérico de 17–20 dígitos.");
      return;
    }

    if (id === "modal_wl_add_user") {
      const added = addUser(guild.id, targetId);
      await interaction.editReply(added ? `✅ Usuário \`${targetId}\` adicionado à whitelist.` : `⚠️ Usuário \`${targetId}\` já estava na whitelist.`);
    } else if (id === "modal_wl_rem_user") {
      const removed = removeUser(guild.id, targetId);
      await interaction.editReply(removed ? `✅ Usuário \`${targetId}\` removido da whitelist.` : `⚠️ Usuário \`${targetId}\` não estava na whitelist.`);
    } else if (id === "modal_wl_add_role") {
      const added = addRole(guild.id, targetId);
      await interaction.editReply(added ? `✅ Cargo \`${targetId}\` adicionado à whitelist.` : `⚠️ Cargo \`${targetId}\` já estava na whitelist.`);
    } else if (id === "modal_wl_rem_role") {
      const removed = removeRole(guild.id, targetId);
      await interaction.editReply(removed ? `✅ Cargo \`${targetId}\` removido da whitelist.` : `⚠️ Cargo \`${targetId}\` não estava na whitelist.`);
    }
    return;
  }

  try { await interaction.deferReply({ flags: MessageFlags.Ephemeral }); }
  catch (e: unknown) { const c = (e as { code?: number })?.code; if (c === 40060 || c === 10062) return; throw e; }

  const guild = interaction.guild;
  if (!guild) { await interaction.editReply("❌ Apenas em servidores."); return; }

  const member = await guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member) { await interaction.editReply("❌ Membro não encontrado."); return; }

  const isAdmin = member.permissions.has(PermissionFlagsBits.Administrator);
  const roleIds = member.roles.cache.map((r) => r.id);
  if (!isAdmin && !isAllowed(guild.id, interaction.user.id, roleIds)) {
    await interaction.editReply("❌ Você não tem permissão para usar esta ação.");
    return;
  }

  const idsRaw = interaction.fields.getTextInputValue("ids");
  const userIds = parseIds(idsRaw);

  if (userIds.length === 0) {
    await interaction.editReply("❌ Nenhum ID válido. Use IDs numéricos de 17–20 dígitos.");
    return;
  }

  const results: { id: string; ok: boolean; error?: string }[] = [];

  if (id === "modal_ban") {
    const reason = safeField(interaction, "reason") || "Sem motivo";
    for (const uid of userIds) {
      try { await guild.bans.create(uid, { reason: `[Órbita Bot] ${reason}` }); results.push({ id: uid, ok: true }); }
      catch (e) { results.push({ id: uid, ok: false, error: errorMsg(e) }); }
    }
    await sendResults(interaction, "🔨 Banimento em Massa", results);

  } else if (id === "modal_kick") {
    const reason = safeField(interaction, "reason") || "Sem motivo";
    for (const uid of userIds) {
      try { const m = await guild.members.fetch(uid); await m.kick(`[Órbita Bot] ${reason}`); results.push({ id: uid, ok: true }); }
      catch (e) { results.push({ id: uid, ok: false, error: errorMsg(e) }); }
    }
    await sendResults(interaction, "👢 Expulsão em Massa", results);

  } else if (id === "modal_timeout") {
    const durationMin = Math.max(1, parseInt(interaction.fields.getTextInputValue("duration") || "10", 10));
    const reason = safeField(interaction, "reason") || "Sem motivo";
    for (const uid of userIds) {
      try { const m = await guild.members.fetch(uid); await m.timeout(durationMin * 60000, `[Órbita Bot] ${reason}`); results.push({ id: uid, ok: true }); }
      catch (e) { results.push({ id: uid, ok: false, error: errorMsg(e) }); }
    }
    await sendResults(interaction, `⏰ Castigo de ${durationMin} min`, results);

  } else if (id === "modal_untimeout") {
    for (const uid of userIds) {
      try { const m = await guild.members.fetch(uid); await m.timeout(null); results.push({ id: uid, ok: true }); }
      catch (e) { results.push({ id: uid, ok: false, error: errorMsg(e) }); }
    }
    await sendResults(interaction, "✅ Castigo Removido", results);

  } else if (id === "modal_addrole") {
    const roleIds2 = parseIds(interaction.fields.getTextInputValue("roles"));
    if (roleIds2.length === 0) { await interaction.editReply("❌ Nenhum ID de cargo válido."); return; }
    const roles = (await Promise.all(roleIds2.map((rid) => (guild.roles.cache.get(rid) ?? guild.roles.fetch(rid).catch(() => null))))).filter(Boolean);
    if (roles.length === 0) { await interaction.editReply("❌ Nenhum dos cargos foi encontrado neste servidor."); return; }
    for (const uid of userIds) {
      try { const m = await guild.members.fetch(uid); await m.roles.add(roles.map((r) => r!.id)); results.push({ id: uid, ok: true }); }
      catch (e) { results.push({ id: uid, ok: false, error: errorMsg(e) }); }
    }
    await sendResults(interaction, `➕ Cargos Adicionados: ${roles.map((r) => r!.name).join(", ")}`, results);

  } else if (id === "modal_removerole") {
    const roleIds3 = parseIds(interaction.fields.getTextInputValue("roles"));
    if (roleIds3.length === 0) { await interaction.editReply("❌ Nenhum ID de cargo válido."); return; }
    const roles = (await Promise.all(roleIds3.map((rid) => (guild.roles.cache.get(rid) ?? guild.roles.fetch(rid).catch(() => null))))).filter(Boolean);
    if (roles.length === 0) { await interaction.editReply("❌ Nenhum dos cargos foi encontrado neste servidor."); return; }
    for (const uid of userIds) {
      try { const m = await guild.members.fetch(uid); await m.roles.remove(roles.map((r) => r!.id)); results.push({ id: uid, ok: true }); }
      catch (e) { results.push({ id: uid, ok: false, error: errorMsg(e) }); }
    }
    await sendResults(interaction, `➖ Cargos Removidos: ${roles.map((r) => r!.name).join(", ")}`, results);

  } else if (id === "modal_nickname") {
    const nick = safeField(interaction, "nick") || null;
    for (const uid of userIds) {
      try { const m = await guild.members.fetch(uid); await m.setNickname(nick); results.push({ id: uid, ok: true }); }
      catch (e) { results.push({ id: uid, ok: false, error: errorMsg(e) }); }
    }
    await sendResults(interaction, nick ? `✏️ Apelido → ${nick}` : "✏️ Apelido Removido", results);

  } else if (id === "modal_movechannel") {
    const channelId = interaction.fields.getTextInputValue("channel").trim();
    const channel = guild.channels.cache.get(channelId) ?? await guild.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isVoiceBased()) { await interaction.editReply(`❌ Canal de voz \`${channelId}\` não encontrado.`); return; }
    for (const uid of userIds) {
      try { const m = await guild.members.fetch(uid); await m.voice.setChannel(channel.id); results.push({ id: uid, ok: true }); }
      catch (e) { results.push({ id: uid, ok: false, error: errorMsg(e) }); }
    }
    await sendResults(interaction, `🔄 Movido para: ${channel.name}`, results);
  }
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

async function sendResults(
  interaction: ModalSubmitInteraction,
  title: string,
  results: { id: string; ok: boolean; error?: string }[]
) {
  const ok = results.filter((r) => r.ok);
  const fail = results.filter((r) => !r.ok);
  const lines: string[] = [];
  if (ok.length) lines.push(`✅ **${ok.length} sucesso(s):**\n${ok.map((r) => `> \`${r.id}\``).join("\n")}`);
  if (fail.length) lines.push(`❌ **${fail.length} falha(s):**\n${fail.map((r) => `> \`${r.id}\` — ${r.error}`).join("\n")}`);
  const embed = makeModerationEmbed(title, lines.join("\n\n"), fail.length === 0);
  await interaction.editReply({ embeds: [embed] });
}

function buildModal(customId: string, title: string, inputs: TextInputBuilder[]): ModalBuilder {
  const modal = new ModalBuilder().setCustomId(customId).setTitle(title);
  modal.addComponents(...inputs.map((inp) => new ActionRowBuilder<TextInputBuilder>().addComponents(inp)));
  return modal;
}

function textInput(customId: string, label: string, required: boolean, style: TextInputStyle, placeholder?: string): TextInputBuilder {
  const inp = new TextInputBuilder()
    .setCustomId(customId)
    .setLabel(label.slice(0, 45))
    .setStyle(style)
    .setRequired(required);
  if (placeholder) inp.setPlaceholder(placeholder.slice(0, 100));
  return inp;
}

function safeField(interaction: ModalSubmitInteraction, key: string): string {
  try { return interaction.fields.getTextInputValue(key)?.trim() ?? ""; }
  catch { return ""; }
}

function errorMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

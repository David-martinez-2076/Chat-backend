import 'dotenv/config';
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import { createServer } from 'http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import path from 'path';
import fs from 'fs';
import compression from 'compression';
import dns from 'dns';
import { info, warn, error, debug } from './utils/logger.js';

// Set DNS resolution order to IPv4 first to help with MongoDB Atlas SRV connections
dns.setDefaultResultOrder('ipv4first');
// Use Google DNS to bypass ISP DNS issues
dns.setServers(['8.8.8.8', '8.8.4.4']);

// Ensure upload directories exist (needed on Railway and other cloud platforms)
const uploadDirs = [
  'uploads/profiles',
  'uploads/messages/images',
  'uploads/messages/audios',
  'uploads/messages/files'
];
uploadDirs.forEach(dir => {
  const fullPath = path.join(process.cwd(), dir);
  if (!fs.existsSync(fullPath)) {
    fs.mkdirSync(fullPath, { recursive: true });
    info(`📁 Created directory: ${fullPath}`);
  }
});
import { apiLimiter, authLimiter, uploadLimiter, messageLimiter } from './middleware/rateLimiter.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { sanitizeBody, sanitizeString, isValidObjectId } from './middleware/sanitize.js';

// Helper function for text sanitization (matching messageController)
const sanitizeText = (text) => {
  if (typeof text !== 'string') return '';
  return sanitizeString(text);
};
import adminRoutes from './routes/admin.js';
import uploadProfileRoutes from './routes/uploadProfile.js';

// Import routes
import authRoutes from './routes/auth.js';
import messageRoutes from './routes/messages.js';
import conversationRoutes from './routes/conversations.js';
import userRoutes from './routes/users.js';
import uploadRoutes from './routes/upload.js';
import groupRoutes from './routes/groups.js';
import friendRoutes from './routes/friends.js';

// Import models
import User from './models/User.js';
import Message from './models/Message.js';
import Conversation from './models/Conversation.js';

const app = express();

// Trust the reverse proxy (e.g. Railway) so req.ip is the real client IP
// for rate limiting instead of the proxy's IP.
app.set('trust proxy', 1);

const server = createServer(app);

// Core Middleware
// ORIGIN supports a comma-separated list of allowed origins
const envOrigins = (process.env.ORIGIN || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

const allowedOrigins = [...new Set([
  ...envOrigins,
  'http://localhost',
  'http://localhost:5000',
  'http://localhost:5173',
  'http://192.168.1.16:5173',
  'http://10.0.2.2:5000',              // Android emulator hitting host backend via special IP
  'http://10.0.2.2',                   // Android emulator without port
  'capacitor://localhost',              // Capacitor native app
  'exp://localhost:8081',              // Expo development
  'exp://192.168.1.16:8081',           // Expo on local network
  'https://chat-app-adham-mostafa-emara-adham-mostafa-emaras-projects.vercel.app', // Vercel (legacy)
  'https://cheery-hummingbird-f04440.netlify.app', // Netlify production frontend (legacy)
  'https://pulse-chat-lol.netlify.app', // Netlify production frontend (old)
  'https://chat-frontend-is91.netlify.app', // Netlify production frontend (current)
  'https://chat-frontend-phi-eight.vercel.app' // Vercel production frontend
])];

// Compression middleware (gzip/brotli) - should be early in the middleware stack
app.use(compression({
  level: 6, // Compression level (1-9, 6 is a good balance)
  filter: (req, res) => {
    // Don't compress if client doesn't support it or if it's already compressed
    if (req.headers['x-no-compression']) {
      return false;
    }
    // Use compression for all text-based responses
    return compression.filter(req, res);
  },
  threshold: 1024, // Only compress responses larger than 1KB
}));

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true); // allow Postman / curl / same-origin
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    warn('❌ CORS blocked origin:', { origin });
    const corsError = new Error('Not allowed by CORS');
    corsError.status = 403;
    return callback(corsError);
  },
  credentials: true
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Input sanitization middleware
app.use(sanitizeBody);

// Apply rate limiting
app.use('/api/', apiLimiter);
app.use('/api/auth', authLimiter);
app.use('/api/upload', uploadLimiter);
app.use('/api/messages', messageLimiter);

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/messages', messageRoutes); 
app.use('/api/conversations', conversationRoutes);
app.use('/api/users', userRoutes);
app.use('/api/upload', uploadRoutes); 
app.use('/api/admin', adminRoutes);
app.use('/api/upload', uploadProfileRoutes);
app.use('/api/groups', groupRoutes);
app.use('/api/friends', friendRoutes);

// Serve static files from uploads directory with optimized caching
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads'), {
  maxAge: process.env.NODE_ENV === 'production' ? '1y' : '1h', // Cache for 1 year in production, 1 hour in dev
  etag: true, // Enable ETag for better caching
  lastModified: true, // Enable Last-Modified headers
  setHeaders: (res, filePath) => {
    // Set appropriate cache headers based on file type
    if (filePath.match(/\.(jpg|jpeg|png|gif|webp|avif|svg)$/i)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // 1 year for images
    } else if (filePath.match(/\.(mp4|webm|mov)$/i)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // 1 year for videos
    } else if (filePath.match(/\.(mp3|m4a|wav|ogg)$/i)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // 1 year for audio
    } else {
      res.setHeader('Cache-Control', 'public, max-age=86400'); // 1 day for other files
    }
  }
}));

// Socket.io setup with optimized configuration for real-time performance
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true
  },
  // Performance optimizations
  pingTimeout: 60000, // 60 seconds before considering connection dead
  pingInterval: 25000, // Ping every 25 seconds
  upgradeTimeout: 30000, // Time to upgrade from polling to websocket
  transports: ['websocket', 'polling'], // Prefer websocket
  allowUpgrades: true,
  perMessageDeflate: {
    threshold: 1024, // Only compress messages larger than 1KB
    zlibDeflateOptions: {
      chunkSize: 16 * 1024 // 16KB chunks
    },
    zlibInflateOptions: {
      windowBits: 15
    },
    clientNoContextTakeover: true,
    serverNoContextTakeover: true
  },
  httpCompression: true,
  maxHttpBufferSize: 1e6, // 1MB max message size
  // Connection state recovery for better reconnection
  connectionStateRecovery: {
    maxDisconnectionDuration: 2 * 60 * 1000, // 2 minutes
    skipMiddlewares: true
  }
});

// Make io accessible to routes for delete functionality
app.set('io', io);

// Helper: returns the conversation if the user is a participant, otherwise null.
// Optionally populates participants' blockedUsers for block checks.
const getConversationForUser = async (conversationId, userId, withBlocked = false) => {
  if (!conversationId || !isValidObjectId(String(conversationId))) return null;
  const query = Conversation.findById(conversationId);
  if (withBlocked) query.populate('participants', 'blockedUsers friends');
  const conv = await query;
  if (!conv) return null;
  const uid = userId.toString();
  const isMember = conv.participants.some(p => ((p._id || p).toString() === uid));
  return isMember ? conv : null;
};

// Socket.io Authentication Middleware
io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth.token;

    if (!token) {
      debug('❌ No token provided');
      return next(new Error('Authentication error: No token provided'));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);

    if (!user) {
      debug('❌ User not found');
      return next(new Error('Authentication error: User not found'));
    }

    // خزن بيانات اليوزر في الـ socket
    socket.userId = user._id.toString();
    socket.username = user.username;

    info('✅ Socket authenticated for user:', user.username);
    next();
  } catch (err) {
    error('❌ Socket authentication error:', err.message);
    next(new Error('Authentication error'));
  }
});

// Socket.io connection handling
io.on('connection', (socket) => {
  info('✅ User connected:', socket.username, '(Socket:', socket.id + ')');

  // Join the user's personal room synchronously so personal updates can be routed immediately.
  // NOTE: All event listeners below are registered synchronously (no await before them),
  // otherwise events emitted by the client right after connecting would be lost while
  // the DB presence update is still in flight.
  socket.join(`user_${socket.userId}`);

  // Join conversation room (only if the user is a participant)
    socket.on('join_conversation', async (conversationId) => {
      try {
        const conv = await getConversationForUser(conversationId, socket.userId);
        if (!conv) {
          socket.emit('socket_error', {
            event: 'join_conversation',
            error: 'Not authorized to join this conversation'
          });
          return;
        }
        socket.join(conversationId);
        info(`User ${socket.username} joined conversation ${conversationId}`);
      } catch (err) {
        error('❌ Socket join_conversation error:', err.message);
      }
    });

    // Handle sending messages
socket.on('edit_message', async (data = {}) => {
  try {
    const { messageId, content, version, requestId } = data;

    if (!isValidObjectId(String(messageId || ''))) {
      socket.emit('edit_message_error', {
        error: 'Invalid message',
        messageId,
        requestId
      });
      return;
    }

    if (!content || !content.trim()) {
      socket.emit('edit_message_error', { 
        error: 'Message content is required',
        messageId,
        requestId 
      });
      return;
    }

    const message = await Message.findById(messageId);
    if (!message) {
      socket.emit('edit_message_error', { 
        error: 'Message not found',
        messageId,
        requestId 
      });
      return;
    }

    // Check if message is deleted
    if (message.isDeleted) {
      socket.emit('edit_message_error', { 
        error: 'Cannot edit deleted message',
        messageId,
        requestId 
      });
      return;
    }

    const isSender = message.sender.toString() === socket.userId;
    if (!isSender) {
      socket.emit('edit_message_error', { 
        error: 'You can only edit your own messages',
        messageId,
        requestId 
      });
      return;
    }

    const isFileOnly = message.attachment && (!message.content || !message.content.trim());
    if (isFileOnly) {
      socket.emit('edit_message_error', { 
        error: 'Cannot edit file-only messages',
        messageId,
        requestId 
      });
      return;
    }

    // Conflict detection (coerce to Number: client may send version as string)
    if (version !== undefined && version !== null && Number(message.version) !== Number(version)) {
      socket.emit('edit_message_conflict', {
        messageId,
        requestId,
        currentVersion: message.version,
        currentContent: message.content,
        error: 'Message was edited by another user'
      });
      return;
    }

    // Store original content if first edit
    if (!message.originalContent && message.content) {
      message.originalContent = message.content;
    }

    const sanitized = sanitizeText(content.trim());
    message.content = sanitized;
    await message.save();

    await message.populate('sender', 'username profilePic avatarDecoration');

    // Emit confirmation to sender first
    socket.emit('edit_message_confirm', {
      messageId,
      requestId,
      message: {
        ...message.toObject(),
        version: message.version
      }
    });

    // Broadcast to all other users in the conversation (derived from the stored message)
    socket.to(message.conversation.toString()).emit('message_edited', {
      ...message.toObject(),
      version: message.version
    });
  } catch (err) {
    error('❌ Socket edit message error:', err);
    socket.emit('edit_message_error', { 
      error: 'Failed to edit message',
      messageId: data?.messageId,
      requestId: data?.requestId
    });
  }
});

socket.on('send_message', async (data = {}, ack) => {
  const respondError = (error) => {
    socket.emit('message_error', { error });
    if (typeof ack === 'function') ack({ error });
  };
  try {
    const { conversationId, content, replyTo } = data;
    const rawAttachment = data.attachment;
    const hasContent = typeof content === 'string' && content.trim().length > 0;
    const attachment = (rawAttachment && typeof rawAttachment === 'object' && typeof rawAttachment.fileUrl === 'string')
      ? {
          fileType: ['image', 'audio', 'video', 'file'].includes(rawAttachment.fileType) ? rawAttachment.fileType : 'file',
          fileName: typeof rawAttachment.fileName === 'string' ? rawAttachment.fileName.slice(0, 255) : 'file',
          fileUrl: rawAttachment.fileUrl,
          fileSize: Number.isFinite(Number(rawAttachment.fileSize)) ? Number(rawAttachment.fileSize) : 0,
          mimeType: typeof rawAttachment.mimeType === 'string' ? rawAttachment.mimeType : 'application/octet-stream'
        }
      : null;

    debug('📤 Socket message from:', socket.username, { content, hasAttachment: !!attachment, replyTo });

    if (!hasContent && !attachment) {
      respondError('Message content or attachment is required');
      return;
    }

    // Verify the sender is a participant and enforce block rules (direct chats)
    const conv = await getConversationForUser(conversationId, socket.userId, true);
    if (!conv) {
      respondError('Not authorized to send messages in this conversation');
      return;
    }

    if (!conv.isGroup) {
      const senderId = socket.userId.toString();
      const senderParticipant = conv.participants.find(p => p._id.toString() === senderId);
      const other = conv.participants.find(p => p._id.toString() !== senderId);
      const otherBlockedSender = other?.blockedUsers?.some(id => id.toString() === senderId);
      const senderBlockedOther = senderParticipant?.blockedUsers?.some(id => id.toString() === other?._id?.toString());
      if (otherBlockedSender) {
        respondError("You can't message this user");
        return;
      }
      if (senderBlockedOther) {
        respondError('You have blocked this user. Unblock them to send messages.');
        return;
      }
      const areFriends =
        senderParticipant?.friends?.some(id => id.toString() === other?._id?.toString()) &&
        other?.friends?.some(id => id.toString() === senderId);
      if (!areFriends) {
        respondError('You must be friends to message this user');
        return;
      }
    }

    // Create message data
    const messageData = {
      conversation: conversationId,
      sender: socket.userId,
    };

    // Only add content if it's a text message (not a file message)
    if (hasContent && !attachment) {
      messageData.content = sanitizeText(content.trim());
    }

    // Add attachment if present
    if (attachment) {
      messageData.attachment = attachment;
    }

    // Add replyTo only if it references a message in the same conversation
    if (replyTo && isValidObjectId(String(replyTo))) {
      const replyInConversation = await Message.exists({ _id: replyTo, conversation: conversationId });
      if (replyInConversation) {
        messageData.replyTo = replyTo;
      }
    }

    const message = await Message.create(messageData);
    await message.populate('sender', 'username profilePic avatarDecoration');
    if (message.replyTo) {
      await message.populate('replyTo', 'content sender attachment');
      if (message.replyTo.sender) {
        await message.populate('replyTo.sender', 'username profilePic avatarDecoration');
      }
    }

    // Update conversation in parallel with message creation
    const [updatedConversation] = await Promise.all([
      Conversation.findByIdAndUpdate(
        conversationId,
        {
          lastMessage: message._id,
          updatedAt: new Date()
        },
        { new: true }
      ).populate('participants', 'username profilePic isOnline displayName avatarDecoration')
       .populate('lastMessage'),
      // Pre-populate message for faster response
      Promise.resolve()
    ]);

    // Convert to plain object to ensure all populated fields are included
    const messageObj = message.toObject ? message.toObject() : (message.toJSON ? message.toJSON() : message);

    // Acknowledge to sender if a callback was provided
    if (typeof ack === 'function') {
      ack({ message: messageObj, messageId: messageObj._id });
    }
    
    // Broadcast to all in conversation - optimized single emit
    io.to(conversationId).emit('new_message', messageObj);

    // Batch conversation updates for better performance
    const participantIds = updatedConversation.participants
      .filter(p => p._id.toString() !== socket.userId)
      .map(p => p._id.toString());

    // Only send updates for 1-on-1 conversations (groups handle updates differently)
    if (!updatedConversation.isGroup && participantIds.length > 0) {
      const senderParticipant = updatedConversation.participants.find(
        p => p._id.toString() === socket.userId
      );
      const otherParticipant = updatedConversation.participants.find(
        p => p._id.toString() !== socket.userId
      );

      if (otherParticipant && senderParticipant) {
        const conversationUpdate = {
          _id: updatedConversation._id,
          otherUser: senderParticipant,
          lastMessage: messageObj,
          updatedAt: updatedConversation.updatedAt
        };

        io.to(`user_${otherParticipant._id}`).emit('conversation_updated', conversationUpdate);
      }
    }

  } catch (err) {
    error('❌ Socket message error:', err);
    respondError('Failed to send message');
  }
});

// Handle delete message
socket.on('delete_message', async (data = {}) => {
  try {
    const { messageId, requestId } = data;
    // Always derive the conversation from the stored message, never trust the client
    info('🗑️ Socket delete message request:', { messageId, user: socket.username });

    if (!isValidObjectId(String(messageId || ''))) {
      socket.emit('delete_message_error', {
        error: 'Invalid message',
        messageId,
        requestId
      });
      return;
    }

    // Verify user can delete this message
    const message = await Message.findById(messageId)
      .populate('conversation')
      .populate('sender');
      
    if (!message) {
      socket.emit('delete_message_error', { 
        error: 'Message not found',
        messageId,
        requestId 
      });
      return;
    }

    // Check if already deleted
    if (message.isDeleted) {
      // Still send confirmation if user owns it
      const isSender = message.sender._id.toString() === socket.userId;
      if (isSender) {
        socket.emit('delete_message_confirm', {
          messageId,
          requestId,
          alreadyDeleted: true
        });
      } else {
        socket.emit('delete_message_error', { 
          error: 'Message not found',
          messageId,
          requestId 
        });
      }
      return;
    }

    const isSender = message.sender._id.toString() === socket.userId;
    // TODO: Add admin check if needed

    if (!isSender) {
      socket.emit('delete_message_error', { 
        error: 'You can only delete your own messages',
        messageId,
        requestId 
      });
      return;
    }

    const conversationId = message.conversation?._id?.toString() || message.conversation?.toString();

    // Soft delete the message
    message.isDeleted = true;
    message.deletedAt = new Date();
    message.deletedBy = socket.userId;
    await message.save();

    // Find new last message
    const newLastMessage = await Message.findOne({ 
      conversation: conversationId,
      isDeleted: { $ne: true }
    }).sort({ createdAt: -1 });

    // Update conversation
    await Conversation.findByIdAndUpdate(conversationId, {
      lastMessage: newLastMessage ? newLastMessage._id : null,
      updatedAt: new Date()
    });

    // Emit confirmation to sender first
    socket.emit('delete_message_confirm', {
      messageId,
      requestId,
      newLastMessage: newLastMessage
    });

    // Broadcast to all other users in the conversation
    socket.to(conversationId).emit('message_deleted', {
      messageId: messageId,
      conversationId: conversationId,
      deletedBy: socket.userId,
      deletedAt: message.deletedAt,
      newLastMessage: newLastMessage
    });

    info('✅ Message deleted via socket:', messageId);

  } catch (err) {
    error('❌ Socket delete message error:', err);
    socket.emit('delete_message_error', { 
      error: 'Failed to delete message',
      messageId: data.messageId,
      requestId: data.requestId
    });
  }
});

    // Message delivered ack from recipient
    socket.on('message_delivered', async ({ conversationId, messageId } = {}) => {
      try {
        const allowed = await getConversationForUser(conversationId, socket.userId);
        if (!allowed) return;
        const msg = await Message.findById(messageId);
        if (!msg || msg.conversation.toString() !== conversationId) return;
        if (msg.sender.toString() === socket.userId.toString()) return; // ignore self
        msg.setDeliveredFor(socket.userId);
        await msg.save();
        const deliveredAt = msg.delivery.find(d => d.user.toString() === socket.userId.toString())?.deliveredAt;
        io.to(conversationId).emit('message_status_update', {
          conversationId,
          messageId,
          userId: socket.userId,
          deliveredAt
        });
      } catch (e) {
        error('Socket message_delivered error:', e.message);
      }
    });

    // Message seen ack from recipient (batch)
    socket.on('message_seen', async ({ conversationId, messageIds } = {}) => {
      try {
        if (!Array.isArray(messageIds) || messageIds.length === 0) return;
        const allowed = await getConversationForUser(conversationId, socket.userId);
        if (!allowed) return;
        const msgs = await Message.find({
          _id: { $in: messageIds },
          conversation: conversationId
        });
        for (const msg of msgs) {
          if (msg.sender.toString() === socket.userId.toString()) continue; // ignore self
          msg.setSeenFor(socket.userId);
          await msg.save();
          const seenAt = msg.delivery.find(d => d.user.toString() === socket.userId.toString())?.seenAt;
          io.to(conversationId).emit('message_status_update', {
            conversationId,
            messageId: msg._id,
            userId: socket.userId,
            seenAt
          });
        }
      } catch (e) {
        error('Socket message_seen error:', e.message);
      }
    });

    // Handle typing indicators
    // Only relay to a room the socket has actually joined (membership verified on join)
    socket.on('typing_start', (conversationId) => {
      if (!conversationId || !socket.rooms.has(conversationId)) return;
      socket.to(conversationId).emit('user_typing', {
        conversationId,
        userId: socket.userId,
        username: socket.username,
        isTyping: true
      });
    });

    socket.on('typing_stop', (conversationId) => {
      if (!conversationId || !socket.rooms.has(conversationId)) return;
      socket.to(conversationId).emit('user_typing', {
        conversationId,
        userId: socket.userId,
        username: socket.username,
        isTyping: false
      });
    });

    // Handle disconnect
    socket.on('disconnect', async () => {
      info('❌ User disconnected:', socket.username, '(Socket:', socket.id + ')');

      try {
        // If the user still has other tabs/devices connected, keep them online
        const remaining = io.sockets.adapter.rooms.get(`user_${socket.userId}`);
        if (remaining && remaining.size > 0) {
          return;
        }

        // حدث حالة اليوزر لـ offline
        await User.findByIdAndUpdate(socket.userId, {
          isOnline: false,
          lastSeen: new Date()
        });

        // أرسل تحديث لكل اليوزرز إن اليوزر ده offline
        socket.broadcast.emit('user_status_changed', {
          userId: socket.userId,
          username: socket.username,
          isOnline: false,
          lastSeen: new Date()
        });
      } catch (err) {
        error('❌ Error updating user status on disconnect:', err);
      }
    });

  // Mark the user online and announce it (async, after listeners are registered)
  (async () => {
    try {
      await User.findByIdAndUpdate(socket.userId, {
        isOnline: true,
        lastSeen: new Date()
      });
      socket.broadcast.emit('user_status_changed', {
        userId: socket.userId,
        username: socket.username,
        isOnline: true,
        lastSeen: new Date()
      });
    } catch (err) {
      error('❌ Error updating user status on connect:', err);
    }
  })();
});

// Route أساسي للتحقق من السيرفر
app.get('/api/health', async (req, res) => {
  const mongoState = mongoose.connection.readyState;
  const mongoStates = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting'
  };
  
  // Check if MongoDB is responsive
  let mongoOk = false;
  try {
    if (mongoState === 1) {
      await mongoose.connection.db.admin().ping();
      mongoOk = true;
    }
  } catch {
    mongoOk = false;
  }
  
  const status = mongoOk ? 200 : 503;
  
  res.status(status).json({
    message: mongoOk ? 'Server is running!' : 'Server is degraded',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    mongodb: {
      status: mongoStates[mongoState] || 'unknown',
      connected: mongoOk
    },
    sockets: {
      connected: io.engine?.clientsCount || 0
    }
  });
});

// 404 handler
app.use(notFoundHandler);

// Global error handler (must be last)
app.use(errorHandler);

// الاتصال بقاعدة البيانات وتشغيل السيرفر
const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '0.0.0.0';
const MONGO_URI = process.env.MONGO_URI;

// MongoDB connection options for stability
const mongooseOptions = {
  maxPoolSize: 10,
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 45000,
  family: 4, // Use IPv4
  heartbeatFrequencyMS: 10000, // Check connection every 10 seconds
};

// Handle MongoDB connection events
mongoose.connection.on('connected', () => {
  info('✅ MongoDB connected');
});

mongoose.connection.on('error', (err) => {
  error('❌ MongoDB connection error:', err);
});

mongoose.connection.on('disconnected', () => {
  warn('⚠️ MongoDB disconnected. Attempting to reconnect...');
});

mongoose.connection.on('reconnected', () => {
  info('✅ MongoDB reconnected');
});

// Handle process-level errors to prevent silent crashes
process.on('unhandledRejection', (reason, promise) => {
  error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (err) => {
  error('❌ Uncaught Exception:', err);
  // Give time to log before exit
  setTimeout(() => process.exit(1), 1000);
});

// Graceful shutdown
const gracefulShutdown = async (signal) => {
  info(`\n${signal} received. Shutting down gracefully...`);
  
  // Close socket.io connections
  io.close(() => {
    info('✅ Socket.io connections closed');
  });
  
  // Close HTTP server
  server.close(() => {
    info('✅ HTTP server closed');
  });
  
  // Close MongoDB connection
  try {
    await mongoose.connection.close();
    info('✅ MongoDB connection closed');
    process.exit(0);
  } catch (err) {
    error('❌ Error during shutdown:', err);
    process.exit(1);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Keep-alive interval to prevent idle disconnections
let keepAliveInterval;

mongoose.connect(MONGO_URI, mongooseOptions)
  .then(() => {
    info('✅ Connected to MongoDB');
    
    // Start keep-alive ping to MongoDB every 30 seconds
    keepAliveInterval = setInterval(async () => {
      try {
        if (mongoose.connection.readyState === 1) {
          await mongoose.connection.db.admin().ping();
        }
      } catch (err) {
        error('❌ MongoDB keep-alive ping failed:', err.message);
      }
    }, 30000);
    
    server.listen(PORT, HOST, () => {
      info(`🚀 Server running on http://${HOST}:${PORT}`);
      info(`🔌 Socket.io ready with authentication`);
      info(`📁 Static files served from: ${path.join(process.cwd(), 'uploads')}`);
      info(`📊 Health check: http://localhost:${PORT}/api/health`);
    });
  })
  .catch(err => {
    error('❌ MongoDB connection error:', err);
    process.exit(1);
  });
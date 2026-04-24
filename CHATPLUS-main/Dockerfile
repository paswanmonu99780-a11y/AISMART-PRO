FROM node:20-slim

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install

# Copy all source files
COPY . .

# Build the frontend
RUN npm run build

# Expose port
EXPOSE 7860

# Set environment
ENV PORT=7860
ENV NODE_ENV=production

# Start the server
CMD ["npx", "tsx", "server.ts"]


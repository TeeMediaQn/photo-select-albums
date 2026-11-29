FROM php:8.2-apache

RUN apt-get update && apt-get install -y --no-install-recommends \
    libsqlite3-dev \
    libonig-dev \
    && docker-php-ext-install pdo_sqlite mbstring fileinfo \
    && a2enmod rewrite headers \
    && rm -rf /var/lib/apt/lists/*

# Bật .htaccess cho đường dẫn sạch (/login, /admin, /admin/users, /dashboard, ...)
RUN sed -i 's/AllowOverride None/AllowOverride All/g' /etc/apache2/apache2.conf

WORKDIR /var/www/html
COPY . /var/www/html

# Gỡ bỏ dữ liệu thử nghiệm hoặc tệp local Windows khỏi container production
RUN rm -rf /var/www/html/backend /var/www/html/scripts /var/www/html/dist /var/www/html/.git \
    && rm -f /var/www/html/data/db.json /var/www/html/data/config.json /var/www/html/start-server.bat \
    && mkdir -p /var/www/html/data/uploads/albums \
    && chown -R www-data:www-data /var/www/html/data \
    && chmod -R 755 /var/www/html/data

EXPOSE 80
